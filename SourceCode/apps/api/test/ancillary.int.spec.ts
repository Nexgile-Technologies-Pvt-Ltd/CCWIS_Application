import { ROLE_GRANTS, VENDOR_SETTINGS } from '@ccwis/model';
import { childCareChecks } from './child-care-flow.js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { cumulativeAdjustmentCap } from './finance-controls-flow.js';
import { collectReceivables } from './receivables-flow.js';
import { writeOffAndReverse } from './receivable-write-off-flow.js';
import { receivableAccounts } from './receivable-accounts-flow.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';
import { activeVendor } from './vendor-flow.js';
import * as payables from './ancillary-payables-flow.js';

/**
 * Increment 47 exit criterion (reference flow ancillary-payment, FD 14): the family worker requests
 * a one-time provider expense for the child's placement; the case supervisor, the finance worker and
 * the fiscal supervisor approve in turn, each checked for their role; an ancillary run pays it.
 * Synthetic data; the placement is back-dated.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
// Calendar days back from today's agency date (not 24-hour steps, which slip a day across a
// daylight-saving change, e.g. just after midnight on the first days of November).
const dateAgo = (days: number) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

describe.skipIf(!url)('Ancillary payments', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const pendingFor = async (user: string, kind: string) =>
    (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as(user))
        .expect(200)
    ).body.filter((a: { kind: string }) => a.kind === kind);
  const decide = async (user: string, kind: string, decision: 'approve' | 'return', status = 201) => {
    const [item] = await pendingFor(user, kind);
    expect(item, `pending ${kind} for ${user}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(user))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'Synthetic decision note' })
      .expect(status);
    return item;
  };
  const cw = async () => as('caseworker');
  const view = async () =>
    (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/ancillary-payments`)
        .set(await cw())
        .expect(200)
    ).body;
  const requestExpense = async (body: Record<string, unknown>, status = 201) =>
    api()
      .post(`/api/v1/finance/cases/${s['case']}/ancillary-payments`)
      .set(await cw())
      .send({
        placementId: s['placement'],
        paymentType: 'clothing',
        fromOn: dateAgo(20),
        toOn: dateAgo(10),
        amountCents: 15_000,
        comments: 'SYN: school clothing for the new term.',
        ...body,
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        finworker: ROLE_GRANTS['finworker']!,
        fiscalsup: ROLE_GRANTS['fiscalsup']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        finance: ['finworker'],
        fiscal: ['fiscalsup'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-47', 'SYN Foster Home Cedar', 'foster-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await decide('supervisor', 'investigation.case-request', 'approve');
    s['case'] = (
      await api()
        .get(inv)
        .set(await cw())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    const removal = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          removedAt: ago(40),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await decide('director', 'casework.removal', 'approve');
    const provider = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await cw())
        .expect(200)
    ).body.find((p: { name: string }) => p.name === 'SYN Foster Home Cedar').id;
    s['placement'] = (
      await api()
        .post(`/api/v1/casework/removals/${removal}/placements`)
        .set(await cw())
        .send({
          providerId: provider,
          setting: 'foster-family-relative',
          startAt: ago(30),
          justification: 'SYN: the relative home keeps the child with family.', // increment 176
        })
        .expect(201)
    ).body.id;
    await decide('director', 'casework.placement', 'approve');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('checks the placement and its dates', async () => {
    expect((await view()).canRequest).toBe(true);
    await requestExpense({ fromOn: dateAgo(45), toOn: dateAgo(10) }, 422);
    await requestExpense({ fromOn: dateAgo(5), toOn: dateAgo(10) }, 422);
    await api()
      .post(`/api/v1/finance/cases/${s['case']}/ancillary-payments`)
      .set(await as('supervisor'))
      .send({
        placementId: s['placement'],
        paymentType: 'clothing',
        fromOn: dateAgo(20),
        toOn: dateAgo(10),
        amountCents: 100,
      })
      .expect(403);
  });

  it('goes through the supervisor, finance review and fiscal supervisor, then an ancillary run pays it', async () => {
    await requestExpense({});
    let [p] = (await view()).payments;
    expect(p).toMatchObject({
      status: 'submitted',
      levels: ['supervisor', 'review', 'fiscal'],
      nextLevel: 'supervisor',
      providerName: 'SYN Foster Home Cedar',
      childPersonId: s['child'],
    });
    const KIND = 'finance.ancillary-payment';
    // Each level checks the role: the fiscal supervisor cannot take the supervisor's level.
    await decide('fiscal', KIND, 'approve', 403);
    const first = await decide('supervisor', KIND, 'approve');
    expect(first.title).toMatch(/^Ancillary payment \(case supervisor\) · SVC-/);
    expect((await view()).payments[0].nextLevel).toBe('review');
    // Q47-2 (increment 58): the finance item opens the case's finance records, not the case page.
    const [review] = await pendingFor('finance', KIND);
    expect(review.link).toBe(`/app/finance/cases/${s['case']}`);
    expect(first.link).toBe(`/app/casework/cases/${s['case']}`);
    const summary = (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/summary`)
        .set(await as('finance'))
        .expect(200)
    ).body;
    expect(summary).toMatchObject({ caseNumber: expect.stringMatching(/^SVC-/), hasExpenses: true });
    expect(
      summary.members.some(
        (m: { personId: string; person: unknown }) => m.personId === s['child'] && m.person,
      ),
    ).toBe(true);
    expect(summary).not.toHaveProperty('removals');
    // The caseworker's role has no finance read path.
    await api()
      .get(`/api/v1/finance/cases/${s['case']}/summary`)
      .set(await cw())
      .expect(403);
    const second = await decide('finance', KIND, 'approve');
    expect(second.title).toMatch(/\(finance review\)/);
    await decide('fiscal', KIND, 'approve');
    [p] = (await view()).payments;
    expect(p).toMatchObject({ status: 'approved', approvedLevels: 3, nextLevel: null });

    const month = dateAgo(0).slice(0, 7);
    // Q72-1 (increment 77): with require-provider-vendor on, the run waits for Cedar's vendor.
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: VENDOR_SETTINGS.key,
      payload: {
        ...VENDOR_SETTINGS,
        rules: VENDOR_SETTINGS.rules.map((r) =>
          r.id === 'require-provider-vendor' ? { ...r, then: { value: 'yes' } } : r,
        ),
      },
    });
    const refused = await api()
      .post('/api/v1/finance/runs')
      .set(await as('finance'))
      .send({ month, type: 'ancillary' })
      .expect(422);
    expect(refused.body.message).toContain('SYN Foster Home Cedar');
    const [cedar] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT id FROM provider.provider_ref WHERE external_id = 'SYN-PRV-47'`,
    );
    await activeVendor(api, as, 'SYN Foster Home Cedar LLC', '000000077', cedar!.id);
    const run = (
      await api()
        .post('/api/v1/finance/runs')
        .set(await as('finance'))
        .send({ month, type: 'ancillary' })
        .expect(201)
    ).body;
    expect(run).toMatchObject({ type: 'ancillary', paymentCount: 1, totalCents: 15_000 });
    const detail = (
      await api()
        .get(`/api/v1/finance/runs/${run.id}`)
        .set(await as('finance'))
        .expect(200)
    ).body;
    expect(detail.ancillaryPayments).toEqual([
      expect.objectContaining({
        providerName: 'SYN Foster Home Cedar',
        paymentType: 'clothing',
        amountCents: 15_000,
      }),
    ]);
    await api()
      .post(`/api/v1/finance/runs/${run.id}/transitions/submit`)
      .set(await as('finance'))
      .expect(201);
    const runItem = await decide('fiscal', 'finance.payment-run', 'approve');
    expect(runItem.title).toMatch(/^Ancillary run · /);
    expect((await view()).payments[0].status).toBe('paid');
  });

  it('a return at the finance review ends it; the worker can withdraw one waiting', async () => {
    await requestExpense({ paymentType: 'respite', amountCents: 40_000 });
    const KIND = 'finance.ancillary-payment';
    await decide('supervisor', KIND, 'approve');
    await decide('finance', KIND, 'return');
    let [p] = (await view()).payments;
    expect(p).toMatchObject({
      status: 'returned',
      approvedLevels: 1,
      decisionNote: 'Synthetic decision note',
    });

    const waiting = (await requestExpense({ paymentType: 'transportation', amountCents: 2_500 })).body.id;
    await api()
      .post(`/api/v1/finance/ancillary-payments/${waiting}/transitions/cancel`)
      .set(await cw())
      .expect(201);
    [p] = (await view()).payments;
    expect(p.status).toBe('cancelled');
    expect(await pendingFor('supervisor', KIND)).toHaveLength(0);
  });

  // Increment 48 (flow ancillary-payment-adjustment): a recovery offsets the next ancillary run.
  it('adjusts a paid ancillary payment: a recovery is approved and settled in the next run', async () => {
    const paid = async () =>
      (
        await api()
          .get('/api/v1/finance/ancillary-payments/paid')
          .set(await as('finance'))
          .expect(200)
      ).body.items.find((p: { paymentType: string }) => p.paymentType === 'clothing');
    let p = await paid();
    expect(p).toMatchObject({ amountCents: 15_000, netCents: 15_000, providerName: 'SYN Foster Home Cedar' });
    // Increment 186 (S1 Fin014 r106-107): the payment's number, payee and client, and the search.
    await payables.ancillarySearch({ api, as, payment: p });
    // Increment 168 (S1 r115-116): the finance worker picks the finance supervisor (required by default).
    const choices = (
      await api()
        .get('/api/v1/finance/approvers')
        .set(await as('finance'))
        .expect(200)
    ).body;
    expect(choices).toEqual({
      required: true,
      approvers: [expect.objectContaining({ id: t.users['fiscal']!.id })],
    });
    const adjust = async (body: Record<string, unknown>, status = 201) =>
      api()
        .post(`/api/v1/finance/ancillary-payments/${p.id}/adjustments`)
        .set(await as('finance'))
        .send({
          direction: 'recovery',
          amountCents: 5_000,
          reason: 'error-correction',
          note: 'SYN: receipts came to less.',
          approverId: t.users['fiscal']!.id,
          ...body,
        })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
    await adjust({ approverId: undefined }, 422);
    await adjust({ approverId: t.users['finance']!.id }, 422);
    // S1 r113: not more than 15% of the payment amount ($150: $22.50).
    await adjust({}, 422);
    // S1 r112: the reasons are Change in Dates and Error Correction.
    await adjust({ amountCents: 2_000, reason: 'overpaid' }, 422);
    // Increment 186 (FD 14 image 11): Service/Structure from its list; a reportable one names its type.
    await payables.refusesBadDetails(adjust);
    // This agency allows 40% for all of a payment's adjustments together (Q168-2 both ways).
    await cumulativeAdjustmentCap(api, as, 40);
    await adjust({ amountCents: 20_000 }, 422);
    await adjust({});
    const KIND = 'finance.ancillary-adjustment';
    const [sent] = await pendingFor('fiscal', KIND);
    expect(sent.assignedTo).toBe(t.users['fiscal']!.id);
    payables.expectPendingAdjustment((await paid()).adjustments[0], sent.id); // Increment 186 (S1 r120).
    // The person who entered it cannot approve it; the fiscal supervisor does.
    await decide('fiscal', KIND, 'approve');
    const supplement = { direction: 'supplement', reason: 'change-in-dates' };
    // Change in Dates needs the new service dates (FD 14 image 11); 40% of $150 is $60, $50 taken.
    await adjust({ ...supplement, amountCents: 1_000 }, 422);
    const dates = { serviceFrom: dateAgo(25), serviceTo: dateAgo(12) };
    await adjust({ ...supplement, ...dates, amountCents: 2_000 }, 422);
    await adjust({ ...supplement, ...dates, serviceTo: dateAgo(30), amountCents: 1_000 }, 422);
    await adjust({ ...supplement, ...dates, amountCents: 1_000 });
    await decide('fiscal', KIND, 'return');
    p = await paid();
    expect(p.netCents).toBe(10_000);
    expect(
      p.adjustments.map((a: { status: string; amountCents: number }) => [a.status, a.amountCents]),
    ).toEqual([
      ['approved', -5_000],
      ['returned', 1_000],
    ]);
    expect(p.adjustments[0]).toMatchObject({ serviceFrom: dateAgo(20), serviceTo: dateAgo(10) });
    expect(p.adjustments[1]).toMatchObject(dates);

    const run = (
      await api()
        .post('/api/v1/finance/runs')
        .set(await as('finance'))
        .send({ month: dateAgo(0).slice(0, 7), type: 'ancillary' })
        .expect(201)
    ).body;
    // Q48-1 (increment 60): nothing to offset the recovery against, so the run pays the provider
    // nothing and raises a receivable for the $50.
    expect(run).toMatchObject({ paymentCount: 1, totalCents: 0, receivableCents: 5_000, offsetCents: 0 });
    const detail = (
      await api()
        .get(`/api/v1/finance/runs/${run.id}`)
        .set(await as('finance'))
        .expect(200)
    ).body;
    expect(detail.ancillaryAdjustments).toEqual([
      expect.objectContaining({
        reason: 'error-correction',
        amountCents: -5_000,
        providerName: 'SYN Foster Home Cedar',
      }),
    ]);
    await api()
      .post(`/api/v1/finance/runs/${run.id}/transitions/submit`)
      .set(await as('finance'))
      .expect(201);
    expect(detail.receivables.raised).toEqual([
      expect.objectContaining({ amountCents: 5_000, status: 'pending', receivableNumber: null }),
    ]);
    await decide('fiscal', 'finance.payment-run', 'approve');
    p = await paid();
    expect(p.adjustments[0].status).toBe('settled');
    payables.expectAdjustmentPayments(p.adjustments, dateAgo(0)); // Increment 186 (S1 r120).
  });

  it('collects receivables by receipt and by offset from the next run (Q48-1)', async () => {
    await collectReceivables({ api, as, decide, requestExpense, dateAgo });
    await writeOffAndReverse({ api, as, decide });
    // Increment 169: the provider's account, collection status, notices, payment plan and audit trail.
    await receivableAccounts({ api, as, decide, dateAgo });
  });

  it('calculates a child-care payment from the child-care tables (increment 160)', async () => {
    await childCareChecks({ api, as, placementId: s['placement']!, requestExpense, view, dateAgo });
  });
});
