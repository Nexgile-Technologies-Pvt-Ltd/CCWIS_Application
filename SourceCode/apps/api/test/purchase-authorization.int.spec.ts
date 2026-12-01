import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { purchasePlanAction, purchaseServiceCase } from './purchase-case-flow.js';
import { activeVendor } from './vendor-flow.js';
import { purchasePayables, serviceLogPurchase } from './purchase-payables-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 45 exit criterion (reference FD 03 and FD 14, purchase authorization funding approval):
 * the family worker requests flex-fund spending for a plan action; the amount sets the approval
 * levels. Increment 238 (OOH-43, Q-A3): under $1,000 the case supervisor, then the funding and the
 * payment approval; from $1,000 the agency director after the case supervisor. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Purchase authorizations', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const pending = async (user: string) =>
    (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as(user))
        .expect(200)
    ).body.filter((a: { kind: string }) => a.kind === 'finance.purchase-authorization');
  const decide = async (user: string, decision: 'approve' | 'return', status = 201) => {
    const [item] = await pending(user);
    expect(item, 'pending purchase authorization').toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(user))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'Synthetic decision note' })
      .expect(status);
  };
  const list = async () =>
    (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const requestPurchase = async (amountCents: number, status = 201) =>
    api()
      .post(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        planItemId: s['action'],
        vendorId: s['vendor'],
        service: 'SYN: parenting class fees',
        amountCents,
        neededOn: '2026-11-02',
        startOn: '2026-11-02',
        endOn: '2026-12-31',
        justification: 'SYN: the plan action needs the class fees paid',
        // Increment 238 (OOH-42): Fiscal Category Code* on the request.
        fiscalCategory: 'child-care',
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  // Increment 168 (FD 14 image 1): the fiscal supervisor sets the fiscal category and approves the funding.
  const fund = async (fiscalCategory = 'transportation', status = 201) => {
    const [pa] = (await list()).authorizations;
    return api()
      .post(`/api/v1/finance/purchase-authorizations/${pa.id}/funding`)
      .set(await as('fiscal'))
      .send({ fiscalCategory, decision: 'approve' })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  };

  // Increment 238: the payment approval, by a fiscal supervisor other than the funding approver.
  const approvePayment = async (user = 'fiscal2', paymentMethod = 'check', status = 201) => {
    const [pa] = (await list()).authorizations;
    return api()
      .post(`/api/v1/finance/purchase-authorizations/${pa.id}/decision`)
      .set(await as(user))
      .send({ decision: 'approve', paymentMethod })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        fiscalsup: ROLE_GRANTS['fiscalsup']!,
        finworker: ROLE_GRANTS['finworker']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        otherSupervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        director2: ['director'],
        fiscal: ['fiscalsup'],
        fiscal2: ['fiscalsup'],
        finance: ['finworker'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await purchaseServiceCase(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['case'] = opened.caseId;
    s['action'] = await purchasePlanAction(api, as, opened.caseId, opened.child);
    s['vendor'] = await activeVendor(api, as, 'SYN Family Services Co', '000000168');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a purchase under $1,000 needs the case supervisor, the funding approval, then the payment approval (increments 168, 238)', async () => {
    const view = await list();
    expect(view.canRequest).toBe(true);
    expect(view.planActions).toEqual([{ id: s['action'], text: 'SYN: parenting classes' }]);
    expect(view.vendors).toEqual([expect.objectContaining({ id: s['vendor'], vendorNumber: 'SYN-0168' })]);
    // Increment 168: the vendor comes from the vendor register (require-vendor), not free text.
    await api()
      .post(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
      .set(await as('caseworker'))
      .send({ vendor: 'SYN Typed Vendor', service: 'SYN: service', amountCents: 100 })
      .expect(422);
    await requestPurchase(45_000);
    // The director is not the first level.
    await decide('director', 'approve', 403);
    // Q45-2 (increment 54): only the case's own supervisor approves the supervisor level.
    await decide('otherSupervisor', 'approve', 403);
    await decide('supervisor', 'approve');
    let [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      status: 'submitted',
      levels: ['supervisor', 'fiscal', 'payment'],
      nextLevel: 'fiscal',
      vendor: 'SYN Family Services Co',
      vendorId: s['vendor'],
      vendorNumber: 'SYN-0168',
      startOn: '2026-11-02',
      endOn: '2026-12-31',
      fiscalCategory: 'child-care',
      statusLabel: 'Forwarded to funding approval',
    });
    // The funding approval checks the fiscal category code it sets (FD 14 image 1).
    await fund('not-a-category', 422);
    await fund();
    [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      status: 'submitted',
      approvedLevels: 2,
      nextLevel: 'payment',
      fiscalCategory: 'transportation',
      fundingStatus: 'Approved',
      paymentStatus: 'Pending',
    });
    // Increment 238: the payment approval names the payment method, and is another person's.
    await decide('fiscal2', 'approve', 422);
    await approvePayment('fiscal', 'check', 403);
    await approvePayment('fiscal2', 'wire', 422);
    await approvePayment();
    [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      status: 'approved',
      approvedLevels: 3,
      paymentMethod: 'check',
      statusLabel: 'Approved',
      paymentStatus: 'Approved',
    });
    expect(pa.authorizationNumber).toMatch(/^PA-\d{2}-\d+$/);
    // FD 14 image 8: the approval history names who forwarded and who approved, with the dates.
    expect(pa.history).toEqual([
      expect.objectContaining({ level: 'supervisor', status: 'Approved', forwardedFrom: expect.any(String) }),
      expect.objectContaining({ level: 'fiscal', status: 'Approved', decidedAt: expect.any(String) }),
      expect.objectContaining({ level: 'payment', status: 'Approved' }),
    ]);
    expect(pa.history[1].forwardedFrom).toBe(pa.history[0].decidedBy);
  });

  it('from $1,000 the agency director approves after the case supervisor (OOH-43, Q-A3)', async () => {
    await requestPurchase(250_000);
    let [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      status: 'submitted',
      levels: ['supervisor', 'director', 'fiscal', 'payment'],
    });
    expect(pa.nextLevel).toBe('supervisor');
    await decide('fiscal', 'approve', 403);
    await decide('supervisor', 'approve');
    [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      status: 'submitted',
      approvedLevels: 1,
      nextLevel: 'director',
      statusLabel: 'Forwarded to agency director',
    });
    await decide('director', 'approve');
    [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({ status: 'submitted', approvedLevels: 2, nextLevel: 'fiscal' });
    // Increment 186 (FD 14 image 1, FIN-PA-7): the Authorization ID from creation.
    expect(pa.authorizationNumber).toMatch(/^PA-/);
    const number = pa.authorizationNumber;
    expect(pa.history.at(-1)).toMatchObject({ level: 'fiscal', status: 'Pending', decidedBy: null });
    await fund('clothing');
    await approvePayment();
    [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({ status: 'approved', approvedLevels: 4, nextLevel: null });
    expect(pa.authorizationNumber).toBe(number);
    expect(pa.approvals.map((a: { level: string }) => a.level)).toEqual([
      'supervisor',
      'director',
      'fiscal',
      'payment',
    ]);
  });

  it('above $5,000 the same chain; one person decides one level of the same purchase', async () => {
    await requestPurchase(600_000);
    let [pa] = (await list()).authorizations;
    expect(pa.levels).toEqual(['supervisor', 'director', 'fiscal', 'payment']);
    await decide('supervisor', 'approve');
    await decide('director', 'approve');
    await fund('other');
    // The funding approver cannot approve the payment too.
    await approvePayment('fiscal', 'check', 403);
    await approvePayment('fiscal2', 'manual-check');
    [pa] = (await list()).authorizations;
    expect(pa.status).toBe('approved');
    expect(pa.history.map((h: { levelLabel: string }) => h.levelLabel)).toEqual([
      'case supervisor',
      'agency director',
      'funding approval',
      'payment approval',
    ]);
  });

  it('a return at any level ends the request; the worker can withdraw one waiting', async () => {
    await requestPurchase(150_000);
    await decide('supervisor', 'approve');
    await decide('director', 'return');
    let [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      status: 'returned',
      approvedLevels: 1,
      decisionNote: 'Synthetic decision note',
    });
    expect(pa.authorizationNumber).toMatch(/^PA-/);
    expect(pa.history.map((h: { status: string }) => h.status)).toEqual(['Approved', 'Denied']);

    const waiting = (await requestPurchase(20_000)).body.id;
    await api()
      .post(`/api/v1/finance/purchase-authorizations/${waiting}/transitions/cancel`)
      .set(await as('caseworker'))
      .expect(201);
    [pa] = (await list()).authorizations;
    expect(pa.status).toBe('cancelled');
    expect(await pending('supervisor')).toHaveLength(0);
  });

  it('refuses an action outside the case plan and requests from others', async () => {
    await api()
      .post(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
      .set(await as('caseworker'))
      .send({ planItemId: s['child'], vendor: 'SYN Vendor', service: 'SYN: service', amountCents: 100 })
      .expect(422);
    await api()
      .post(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
      .set(await as('supervisor'))
      .send({ vendor: 'SYN Vendor', service: 'SYN: service', amountCents: 100 })
      .expect(403);
    // Increment 186 (FIN-PA-1): a purchase for a vendor service on the case's service log.
    await serviceLogPurchase({ api, as, caseId: s['case']!, vendorId: s['vendor']!, otherId: s['child']! });
  });

  // Increment 46 (flow pa-payment-approval, FD 14): the vendor's invoice is paid against the
  // authorization, approved by the fiscal supervisor and paid in a vendor payment run.
  it('pays vendor invoices against the authorization in a vendor run', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const overview = async () =>
      (
        await api()
          .get('/api/v1/finance/purchase-payments')
          .set(await as('finance'))
          .expect(200)
      ).body.find((p: { amountCents: number }) => p.amountCents === 250_000);
    let pa = await overview();
    expect(pa).toMatchObject({ remainingCents: 250_000, vendor: 'SYN Family Services Co' });
    expect(pa.caseNumber).toMatch(/^SVC-/);
    // Increment 72 (FR8.21): the invoice names an active vendor.
    const vendorId = s['vendor'];
    await api()
      .post(`/api/v1/finance/purchase-authorizations/${pa.id}/payments`)
      .set(await as('finance'))
      .send({
        invoiceNumber: 'SYN-INV-0',
        invoiceOn: today,
        serviceOn: today,
        amountCents: 100,
        paymentMethod: 'check',
      })
      .expect(422);
    // Increment 168 (FD 14 image 8): Payment Method* (Check, Corporate Card, Manual Check) and 1099.
    const invoice = async (invoiceNumber: string, amountCents: number, status = 201, extra = {}) =>
      api()
        .post(`/api/v1/finance/purchase-authorizations/${pa.id}/payments`)
        .set(await as('finance'))
        .send({
          invoiceNumber,
          invoiceOn: today,
          serviceOn: today,
          amountCents,
          vendorId,
          paymentMethod: 'check',
          ...extra,
        })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
    await invoice('SYN-INV-1', 300_000, 422);
    await invoice('SYN-INV-1', 1_000, 422, { paymentMethod: 'wire' });
    await invoice('SYN-INV-1', 1_000, 422, { reportable1099: true });
    await invoice('SYN-INV-1', 120_000, 201, {
      storeReceiptId: 'SYN-RCPT-1',
      reportable1099: true,
      type1099: 'nec',
    });
    await invoice('syn-inv-1', 1_000, 422);
    pa = await overview();
    expect(pa.remainingCents).toBe(130_000);
    expect(pa).toMatchObject({ fiscalCategory: 'clothing', startOn: '2026-11-02' });
    expect(pa.payments[0]).toMatchObject({
      paymentMethod: 'check',
      storeReceiptId: 'SYN-RCPT-1',
      reportable1099: true,
      type1099: 'nec',
    });

    const decidePayment = async (decision: 'approve' | 'return', user = 'fiscal') => {
      const [item] = (
        await api()
          .get('/api/v1/work/approvals')
          .set(await as(user))
          .expect(200)
      ).body.filter((a: { kind: string }) => a.kind === 'finance.pa-payment');
      expect(item, 'pending purchase payment').toBeTruthy();
      await api()
        .post(`/api/v1/work/approvals/${item.id}/decide`)
        .set(await as(user))
        .set('If-Match', String(item.version))
        .send({ decision, note: 'Synthetic payment note' })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
      return item;
    };
    // Q46-1 (increment 54): from $1,000 the program manager approves after the fiscal supervisor.
    await decidePayment('approve');
    expect((await decidePayment('approve', 'director')).title).toMatch(/(program manager)/);
    await invoice('SYN-INV-2', 50_000);
    await decidePayment('return');
    pa = await overview();
    expect(pa.remainingCents).toBe(130_000);
    expect(pa.payments.map((p: { status: string }) => p.status)).toEqual(['approved', 'returned']);

    const month = today.slice(0, 7);
    const run = (
      await api()
        .post('/api/v1/finance/runs')
        .set(await as('finance'))
        .send({ month, type: 'vendor' })
        .expect(201)
    ).body;
    expect(run).toMatchObject({ type: 'vendor', paymentCount: 1, totalCents: 120_000 });
    const detail = (
      await api()
        .get(`/api/v1/finance/runs/${run.id}`)
        .set(await as('finance'))
        .expect(200)
    ).body;
    expect(detail.vendorPayments).toEqual([
      expect.objectContaining({ invoiceNumber: 'SYN-INV-1', authorizationNumber: pa.authorizationNumber }),
    ]);
    await api()
      .post(`/api/v1/finance/runs/${run.id}/transitions/submit`)
      .set(await as('finance'))
      .expect(201);
    const [item] = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('fiscal'))
        .expect(200)
    ).body.filter((a: { kind: string }) => a.kind === 'finance.payment-run');
    expect(item.title).toMatch(/^Vendor run · /);
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('fiscal'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic run note' })
      .expect(201);
    pa = await overview();
    expect(pa.payments[0].status).toBe('paid');
    // Increment 186: accounts payable detail, check status, documents and the vendor's 1099 defaults.
    await purchasePayables({ api, as, authorizationId: pa.id, vendorId: vendorId!, today });
  });
});
