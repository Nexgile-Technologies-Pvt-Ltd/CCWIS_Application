import { ROLE_GRANTS } from '@ccwis/model';
import { ADMIN_GRANTS } from './config-override.js';
import { iveIfMatchChecks, iveSettingsChecks } from './ive-settings-flow.js';
import { iveDeemingChecks } from './ive-deeming-flow.js';
import { ivePlacementStepChecks } from './ive-placement-step-flow.js';
import {
  iveClaimingChecks,
  iveListChecks,
  iveRecordsChecks,
  iveReportChecks,
  placeChild,
} from './ive-records-flow.js';
import {
  iveInheritedChecks,
  iveSignatureChecks,
  iveWorksheetChecks,
  SIGNATURE,
  worksheetV3,
} from './ive-signature-flow.js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';
import { maintenancePayables } from './maintenance-payables-flow.js';

/**
 * Increment 13 (model2.json `ive-foster-care-eligibility`, FD 11): an approved removal opens the
 * Title IV-E determination; the IV-E supervisor assigns it; the specialist completes the worksheet
 * and determines from the case, the court orders and the placement; the IV-E supervisor approves.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const chicago = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);

describe.skipIf(!url)('Title IV-E foster care determination', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const approve = async (who: string, kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(who))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(who))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };
  const view = async (who = 'ivespec') =>
    (
      await api()
        .get(`/api/v1/eligibility/determinations/${s['ive']}`)
        .set(await as(who))
        .expect(200)
    ).body;
  let worksheet: Record<string, unknown> = {};
  const determine = async () =>
    api()
      .post(`/api/v1/eligibility/determinations/${s['ive']}/determine`)
      .set(await as('ivespec'))
      .expect(201);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        ivespec: ROLE_GRANTS['ivespec']!,
        ivesup: ROLE_GRANTS['ivesup']!,
        finworker: ROLE_GRANTS['finworker']!,
        fiscalsup: ROLE_GRANTS['fiscalsup']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        ivespec: ['ivespec'],
        otherSpec: ['ivespec'],
        ivesup: ['ivesup'],
        finworker: ['finworker'],
        fiscalsup: ['fiscalsup'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-9', 'SYN Foster Home Ivy', 'foster-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    // Increment 170: citizenship is inherited from the person profile; worksheet v3.
    await tenantQuery(t.pool, t.agencyId, `UPDATE person.person SET us_citizen = 'yes' WHERE id = $1`, [
      opened.child,
    ]);
    worksheet = worksheetV3(opened.parent, chicago(new Date(Date.now() - 2 * DAY)));
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await approve('director', 'investigation.case-request');
    s['case'] = (
      await api()
        .get(inv)
        .set(await as('caseworker'))
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['removedAt'] = new Date(Date.now() - 2 * DAY).toISOString();
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          removedAt: s['removedAt'],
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
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('an approved removal and placement open the determination for the IV-E supervisor with the 60-day timer', async () => {
    await approve('director', 'casework.removal');
    // Increment 188 (IVE-FC-1, S3-FC r2): removed is not enough; the episode waits for the placement.
    await placeChild({ api, as, approve, removal: s['removal']!, startAt: s['removedAt']!, first: true });
    const queue = await api()
      .get('/api/v1/eligibility/determinations?scope=to-be-assigned')
      .set(await as('ivesup'))
      .expect(200);
    expect(queue.body).toHaveLength(1);
    s['ive'] = queue.body[0].id;
    await api()
      .get('/api/v1/eligibility/determinations?scope=all')
      .set(await as('ivespec'))
      .expect(403);
    const v = await view('ivesup');
    expect(v).toMatchObject({ status: 'to-be-assigned', type: 'foster-care', canAssign: true });
    expect(v.timers[0].label).toMatch(/^IV-E initial determination/);
    await iveListChecks({ api, as, removedOn: chicago(new Date(s['removedAt']!)) }); // Increment 188
    await api()
      .post(`/api/v1/eligibility/determinations/${s['ive']}/transitions/assign`)
      .set(await as('ivesup'))
      .send({ specialistId: t.users['ivespec']!.id })
      .expect(201);
    await api()
      .get(`/api/v1/eligibility/determinations/${s['ive']}`)
      .set(await as('otherSpec'))
      .expect(403);
  });

  it('without the worksheet and court findings the determination is incomplete', async () => {
    await api()
      .post(`/api/v1/eligibility/determinations/${s['ive']}/determine`)
      .set(await as('otherSpec'))
      .expect(403);
    await determine();
    const v = await view();
    expect(v.outcome).toBe('incomplete');
    expect(
      Object.fromEntries(v.components.map((c: { key: string; result: string }) => [c.key, c.result])),
    ).toMatchObject({
      'court-order': 'missing',
      'income-summary': 'missing',
      demographics: 'pass',
      placement: 'pass',
    });
    iveInheritedChecks(v, s['parent']!);
    await iveSettingsChecks({ api, as, id: s['ive']!, view });
  });

  it('with the worksheet, the court order and a licensed placement it is eligible and reimbursable', async () => {
    const opened = await view();
    await api()
      .put(`/api/v1/eligibility/determinations/${s['ive']}/worksheet`)
      .set(await as('ivespec'))
      .set('If-Match', String(opened.version))
      .send({ answers: worksheet })
      .expect(200);
    const petition = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          type: 'cina',
          filedOn: chicago(new Date(s['removedAt']!)),
          court: 'SYN Court',
        })
        .expect(201)
    ).body.id;
    const hearing = (
      await api()
        .post(`/api/v1/court/petitions/${petition}/hearings`)
        .set(await as('caseworker'))
        .send({ type: 'shelter', scheduledAt: s['removedAt'] })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/court/hearings/${hearing}/outcome`)
      .set(await as('caseworker'))
      .send({ status: 'held', heldAt: s['removedAt'] })
      .expect(201);
    await api()
      .post(`/api/v1/court/hearings/${hearing}/order`)
      .set(await as('caseworker'))
      .send({
        orderedOn: chicago(new Date(s['removedAt']!)),
        type: 'shelter-care',
        contraryToWelfare: true,
        reasonableEffortsPrevent: true,
      })
      .expect(201);
    s['hearing'] = hearing;
    // Income above the need standard makes the child ineligible.
    const read = await view();
    await api()
      .put(`/api/v1/eligibility/determinations/${s['ive']}/worksheet`)
      .set(await as('ivespec'))
      .set('If-Match', String(read.version))
      .send({ answers: { ...worksheet, monthlyIncome: 900 } })
      .expect(200);
    await determine();
    expect((await view()).outcome).toBe('ineligible');
    // Increment 132 (F4 phase 1): saves the worksheet with If-Match after a stale attempt.
    await iveIfMatchChecks({ api, as, id: s['ive']!, view, answers: worksheet });
    await determine();
    const v = await view();
    expect(v.outcome).toBe('eligible-reimbursable');
    expect(v.components.every((c: { result: string }) => c.result === 'pass')).toBe(true);
    expect(v.ruleRefs).toEqual(
      expect.arrayContaining([
        'ive.parameters@v2',
        'ive.afdc-need-standard@v2',
        'ive.foster-care-outcome@v2',
      ]),
    );
    expect(v.outcomeBasis).toMatchObject({ rule: 'all-met', citation: expect.stringMatching(/672/) });
    await iveWorksheetChecks({ api, as, id: s['ive']!, version: v.version, worksheet, child: s['child']! });
    await iveDeemingChecks({ api, as, id: s['ive']!, view }); // Increment 160
    await ivePlacementStepChecks({ api, as, t, removal: s['removal']!, view, approve }); // Increment 183
    // Increment 188 (IVE-FC-33, FC-62): month-level claiming and the worksheets.
    await iveClaimingChecks({ api, as, t, id: s['ive']!, hearing: s['hearing']!, view });
    await iveReportChecks({ api, as, id: s['ive']! });
  });

  it('the specialist signs and sends it; the IV-E supervisor signs and approves; the timer is satisfied', async () => {
    await iveSignatureChecks({ api, as, id: s['ive']!, view, today: chicago(new Date()) });
    const v = await view('ivesup');
    expect(v).toMatchObject({ status: 'approved', supervisorSignature: SIGNATURE });
    expect(v.timers).toEqual([]);
    // Increment 170 (FD 11 img38): the first review period starts on the removal date.
    expect(v.periods.map((p: { periodStart: string | null }) => p.periodStart)).toEqual([
      null,
      chicago(new Date(s['removedAt']!)),
    ]);
    // Increment 188 (IVE-FC-65, FC-10, FC-8): approvals tab, disposition, history, attachments.
    await iveRecordsChecks({ api, as, id: s['ive']!, child: s['child']! });
  });

  it('maintenance: the month is validated by the worker, paid from Title IV-E, approved by the fiscal supervisor', async () => {
    const month = chicago(new Date(s['removedAt']!)).slice(0, 7);
    const gen = await api()
      .post('/api/v1/finance/validations/generate')
      .set(await as('finworker'))
      .send({ month })
      .expect(201);
    expect(gen.body.created).toBe(1);
    await api()
      .post('/api/v1/finance/validations/generate')
      .set(await as('finworker'))
      .send({ month })
      .expect(201);
    const mine = await api()
      .get(`/api/v1/finance/validations?month=${month}&scope=mine`)
      .set(await as('caseworker'))
      .expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0]).toMatchObject({ status: 'pending', providerName: 'SYN Foster Home Ivy' });
    await api()
      .post(`/api/v1/finance/validations/${mine.body[0].id}/validate`)
      .set(await as('finworker'))
      .expect(403);
    const validated = await api()
      .post(`/api/v1/finance/validations/${mine.body[0].id}/validate`)
      .set(await as('caseworker'))
      .expect(201);
    expect(validated.body.status).toBe('validated');
    const run = (
      await api()
        .post('/api/v1/finance/runs')
        .set(await as('finworker'))
        .send({ month })
        .expect(201)
    ).body;
    expect(run).toMatchObject({ status: 'draft', paymentCount: 1 });
    await api()
      .post('/api/v1/finance/runs')
      .set(await as('finworker'))
      .send({ month })
      .expect(422);
    const detail = (
      await api()
        .get(`/api/v1/finance/runs/${run.id}`)
        .set(await as('finworker'))
        .expect(200)
    ).body;
    const [p] = detail.payments;
    expect(p).toMatchObject({
      fundingSource: 'title-iv-e',
      dailyRateCents: 2700,
      childName: expect.any(String),
    });
    expect(p.amountCents).toBe(2700 * p.days);
    expect(detail.iveCents).toBe(p.amountCents);
    await api()
      .post(`/api/v1/finance/runs/${run.id}/transitions/submit`)
      .set(await as('finworker'))
      .expect(201);
    await approve('fiscalsup', 'finance.payment-run');
    const done = (
      await api()
        .get(`/api/v1/finance/runs/${run.id}`)
        .set(await as('fiscalsup'))
        .expect(200)
    ).body;
    expect(done.status).toBe('approved');
    expect(done.payments.map((x: { status: string }) => x.status)).toEqual(['approved']);
    s['maintenanceMonth'] = month;
  });

  it('adjusts an approved maintenance payment: a recovery settles in the next run and lowers its IV-E total (Q48-2)', async () => {
    const month = s['maintenanceMonth']!;
    const paid = async () =>
      (
        await api()
          .get(`/api/v1/finance/maintenance-payments/paid?month=${month}`)
          .set(await as('finworker'))
          .expect(200)
      ).body;
    // Increment 186 (S1 Fin012): the search, Payment ID, statement and check status.
    const p = await maintenancePayables({ api, as, month, finance: 'finworker', reader: 'caseworker' });
    const adjust = async (body: Record<string, unknown>, status = 201) =>
      api()
        .post(`/api/v1/finance/maintenance-payments/${p.id}/adjustments`)
        .set(await as('finworker'))
        .send({ reason: 'days', note: 'SYN: the child left a day early', ...body })
        .expect(status);
    await adjust({ direction: 'recovery', amountCents: p.amountCents + 1 }, 422);
    await adjust({ direction: 'recovery', amountCents: 2700 });
    await approve('fiscalsup', 'finance.maintenance-adjustment');
    const [first] = (await paid())[0].adjustments;
    expect(first).toMatchObject({ amountCents: -2700, status: 'approved', fundingSource: 'title-iv-e' });

    const [y, m] = month.split('-').map(Number) as [number, number];
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    const run = (
      await api()
        .post('/api/v1/finance/runs')
        .set(await as('finworker'))
        .send({ month: next })
        .expect(201)
    ).body;
    // Increment 60: nothing paid to offset it against, so the $27 becomes a receivable; the IV-E
    // total still carries the recovery.
    expect(run).toMatchObject({ paymentCount: 1, totalCents: 0, iveCents: -2700, receivableCents: 2700 });
    const detail = (
      await api()
        .get(`/api/v1/finance/runs/${run.id}`)
        .set(await as('finworker'))
        .expect(200)
    ).body;
    expect(detail.maintenanceAdjustments).toEqual([
      expect.objectContaining({ amountCents: -2700, reason: 'days', status: 'approved' }),
    ]);
    await api()
      .post(`/api/v1/finance/runs/${run.id}/transitions/submit`)
      .set(await as('finworker'))
      .expect(201);
    await approve('fiscalsup', 'finance.payment-run');
    const [after] = await paid();
    expect(after.netCents).toBe(p.amountCents - 2700);
    expect(after.adjustments[0].status).toBe('settled');
  });
});
