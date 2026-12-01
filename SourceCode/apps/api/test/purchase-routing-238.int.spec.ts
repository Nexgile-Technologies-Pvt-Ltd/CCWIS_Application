import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purchaseServiceCase } from './purchase-case-flow.js';
import { activeVendor } from './vendor-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 238 (OOH-42..44, part B13): SAVE before sending (the invoices attach to the saved
 * request), Send for approval ("Forwarded to case supervisor"), the supervisor's Approve with the
 * chosen finance user, Return or Deny, the Funding approval and Payment approval sub-tabs, and the
 * payment method at the payment approval. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Purchase authorization routing (increment 238)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const id = (u: string) => t.users[u]!.id;
  const list = async () =>
    (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const create = async (body: Record<string, unknown>, status = 201) =>
    (
      await api()
        .post(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
        .set(await as('caseworker'))
        .send({
          vendorId: s['vendor'],
          service: 'SYN: day care fees',
          amountCents: 60_000,
          startOn: '2026-11-02',
          endOn: '2026-11-30',
          fiscalCategory: 'child-care',
          justification: 'SYN: the parent starts a job training course',
          ...body,
        })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;
  const decision = async (user: string, paId: string, body: Record<string, unknown>, status = 201) =>
    (
      await api()
        .post(`/api/v1/finance/purchase-authorizations/${paId}/decision`)
        .set(await as(user))
        .send(body)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;
  const stage = async (user: string, which: 'funding' | 'payment') =>
    (
      await api()
        .get(`/api/v1/finance/purchase-approvals?stage=${which}`)
        .set(await as(user))
        .expect(200)
    ).body as { id: string; canDecide: boolean; statusLabel: string; assignedTo: string | null }[];

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        fiscalsup: ROLE_GRANTS['fiscalsup']!,
        finworker: ROLE_GRANTS['finworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        fiscal: ['fiscalsup'],
        fiscal2: ['fiscalsup'],
        finance: ['finworker'],
      },
      { productDefaults: true },
    )) as T;
    s['case'] = (await purchaseServiceCase(api, as, id('caseworker'))).caseId;
    s['vendor'] = await activeVendor(api, as, 'SYN Day Care Co', '000000238');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('OOH-42: the request asks for the fiscal category and the dates, with a default supervisor note', async () => {
    const view = await list();
    expect(view).toMatchObject({ fiscalCategoryAtRequest: true });
    expect(view.defaultSupervisorNote).toMatch(/^Please review/);
    await create({ fiscalCategory: undefined }, 422);
    await create({ fiscalCategory: 'not-a-category' }, 422);
    await create({ startOn: undefined }, 422);
    await create({ endOn: '2026-10-01' }, 422);
  });

  it('SAVE keeps the request with its Authorization ID; its invoices follow the request read rule', async () => {
    const saved = await create({ save: true, supervisorNote: 'SYN: please review the day care fees' });
    expect(saved).toMatchObject({
      status: 'draft',
      statusLabel: 'Saved, not sent',
      supervisorNote: 'SYN: please review the day care fees',
      authorizationNumber: expect.stringMatching(/^PA-/),
    });
    const queue = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(queue.body.filter((a: { kind: string }) => a.kind === 'finance.purchase-authorization')).toEqual(
      [],
    );
    const docs = async (user: string) =>
      (
        await api()
          .get(`/api/v1/documents?subjectType=finance.purchase-authorization&subjectId=${saved.id}`)
          .set(await as(user))
      ).status;
    expect(await docs('caseworker')).toBe(200);
    expect(await docs('fiscal')).toBe(200);
    expect(await docs('intakeWorker')).toBe(403);
    // Send for approval: "Forwarded to case supervisor".
    const sent = (
      await api()
        .post(`/api/v1/finance/purchase-authorizations/${saved.id}/transitions/submit`)
        .set(await as('caseworker'))
        .expect(201)
    ).body;
    expect(sent).toMatchObject({ status: 'submitted', statusLabel: 'Forwarded to case supervisor' });
    await api()
      .post(`/api/v1/finance/purchase-authorizations/${saved.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    s['pa'] = saved.id;
  });

  it('OOH-44: the supervisor approves and picks the finance user; Route Funding Approval lists only funding approvers', async () => {
    await api()
      .get(`/api/v1/finance/purchase-authorizations/${s['pa']}/next-approvers`)
      .set(await as('fiscal'))
      .expect(403);
    const next = (
      await api()
        .get(`/api/v1/finance/purchase-authorizations/${s['pa']}/next-approvers`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(next.level).toBe('fiscal');
    expect(next.approvers.map((a: { id: string }) => a.id).sort()).toEqual(
      [id('fiscal'), id('fiscal2')].sort(),
    );
    // The requester never decides; someone outside the level cannot be chosen.
    await decision('caseworker', s['pa']!, { decision: 'approve' }, 403);
    await decision('supervisor', s['pa']!, { decision: 'approve', assignTo: id('finance') }, 422);
    const done = await decision('supervisor', s['pa']!, { decision: 'approve', assignTo: id('fiscal2') });
    expect(done.statusLabel).toBe('Forwarded to funding approval');
    const [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      assignedTo: id('fiscal2'),
      fundingStatus: 'Pending',
      paymentStatus: 'Not started',
    });

    // Funding approval sub-tab: the request sent to fiscal2 is theirs to decide.
    expect((await stage('fiscal', 'funding')).find((r) => r.id === s['pa'])?.canDecide).toBe(false);
    expect((await stage('fiscal2', 'funding')).find((r) => r.id === s['pa'])).toMatchObject({
      canDecide: true,
      statusLabel: 'Forwarded to funding approval',
    });
    expect(await stage('fiscal2', 'payment')).toEqual([]);
    await decision('fiscal', s['pa']!, { decision: 'approve' }, 403);
    // Send for payment approval, to fiscal.
    const funded = await decision('fiscal2', s['pa']!, {
      decision: 'approve',
      fiscalCategory: 'transportation',
      assignTo: id('fiscal'),
    });
    expect(funded.statusLabel).toBe('Forwarded to payment approval');
  });

  it('OOH-44: the payment approval sub-tab, the payment method, then Approved', async () => {
    expect((await stage('fiscal', 'payment')).find((r) => r.id === s['pa'])?.canDecide).toBe(true);
    expect((await stage('fiscal2', 'payment')).find((r) => r.id === s['pa'])?.canDecide).toBe(false);
    await decision('fiscal', s['pa']!, { decision: 'approve' }, 422);
    const paid = await decision('fiscal', s['pa']!, { decision: 'approve', paymentMethod: 'check' });
    expect(paid).toMatchObject({ status: 'approved', statusLabel: 'Approved' });
    const [pa] = (await list()).authorizations;
    expect(pa).toMatchObject({
      fiscalCategory: 'transportation',
      paymentMethod: 'check',
      fundingStatus: 'Approved',
      paymentStatus: 'Approved',
      actualCents: 0,
      assignedTo: null,
    });
  });

  it('$1,000 or more goes to the agency director; Deny needs a reason and ends the request', async () => {
    const big = await create({ amountCents: 150_000 });
    expect(big).toMatchObject({ levels: ['supervisor', 'director', 'fiscal', 'payment'] });
    const next = (
      await api()
        .get(`/api/v1/finance/purchase-authorizations/${big.id}/next-approvers`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(next).toMatchObject({ level: 'director', approvers: [{ id: id('director') }] });
    const up = await decision('supervisor', big.id, { decision: 'approve' });
    expect(up.statusLabel).toBe('Forwarded to agency director');
    await decision('director', big.id, { decision: 'deny' }, 422);
    const denied = await decision('director', big.id, { decision: 'deny', note: 'SYN: not a plan service' });
    expect(denied).toMatchObject({ status: 'denied', statusLabel: 'Denied' });
    const [pa] = (await list()).authorizations;
    expect(pa.history.map((h: { status: string }) => h.status)).toEqual(['Approved', 'Denied']);
    await decision('director', big.id, { decision: 'approve' }, 422);
  });

  it('the supervisor can Return or Deny at the first level', async () => {
    const small = await create({ amountCents: 9_900 });
    await decision('supervisor', small.id, { decision: 'return' }, 422);
    const back = await decision('supervisor', small.id, { decision: 'return', note: 'SYN: add the dates' });
    expect(back).toMatchObject({ status: 'returned', statusLabel: 'Returned' });
  });
});
