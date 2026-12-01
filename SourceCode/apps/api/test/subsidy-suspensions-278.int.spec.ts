import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedPlacement, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 278 (ADR-014; GAP4-4, GAP4-7…4-12, GAP4-25, GAP4-33…4-36, GAP4-42, GAP4-43; Q11): a child
 * with a guardianship agreement in effect re-enters care. The approved removal creates the system
 * suspension (removal + 30 days, approved); the placement is refused until the worker moves the
 * suspension's start back to the placement date and the supervisor approves it; after the child goes
 * home the worker enters the end date (on or after the exit) and the supervisor approves it; an
 * ended, approved suspension cannot change. A manual suspension and an adoption suspension go to the
 * supervisor too. The agreement, the rate and the guardianship are written directly (their screens are
 * increments 268-275). Synthetic data and amounts only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const localDay = (iso: string, plusDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date(new Date(iso).getTime() + plusDays * DAY),
  );

describe.skipIf(!url)('Increment 278: suspensions and the placement overlap block', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const q = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, text, params);
  const view = async (program = 'guardianship', who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/subsidy-suspensions`)
        .query({ childPersonId: s['child'], program })
        .set(await as(who))
        .expect(200)
    ).body;
  const version = async (id: string) =>
    String(
      (await q<{ version: number }>(`SELECT version FROM finance.subsidy_suspension WHERE id = $1`, [id]))[0]!
        .version,
    );
  const change = async (id: string, body: Record<string, unknown>, who = 'caseworker') =>
    api()
      .put(`/api/v1/finance/subsidy-suspensions/${id}`)
      .set(await as(who))
      .set('If-Match', await version(id))
      .send(body);
  const inbox = async () =>
    (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body as { id: string; version: number; kind: string; title: string; link?: string }[];
  const decideIt = async (decision: 'approve' | 'return', note?: string) => {
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-suspension')!;
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision, note });
  };
  const row = async (id: string) =>
    (
      await q<Record<string, unknown>>(
        `SELECT status, from_on::text, to_on::text, approved_from_on::text, approved_to_on::text, decision_note
           FROM finance.subsidy_suspension WHERE id = $1`,
        [id],
      )
    )[0]!;
  const place = async (startAt: string) =>
    api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: s['provider'],
        setting: 'foster-family-non-relative',
        startAt,
        justification: 'SYN: no relative available on the night of removal.',
      });
  const agreement = async (program: string, startOn: string) =>
    (
      await q<{ id: string }>(
        `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type,
           start_on, end_on, status, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, '2037-03-02', 'approved', 1, $7, $7) RETURNING id`,
        [
          t.agencyId,
          s['case'],
          s['child'],
          program,
          program === 'guardianship' ? 'title-iv-e-guardianship' : 'title-iv-e-adoption-assistance',
          startOn,
          t.users['supervisor']!.id,
        ],
      )
    )[0]!.id;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Suspendfield');
    Object.assign(s, { case: opened.caseId, child: opened.child });
    s['caseNumber'] = (
      await q<{ case_number: string }>(`SELECT case_number FROM casework.service_case WHERE id = $1`, [
        s['case'],
      ])
    )[0]!.case_number;
    s['provider'] = (
      await q<{ id: string }>(
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, 'SYN-PRV-265', 'SYN Foster Home Rowan', 'foster-home', 'licensed', 2, $1, $1) RETURNING id`,
        [t.agencyId],
      )
    )[0]!.id;
    // The guardianship granted by the closing checklist (Q6) with an approved agreement and rate.
    const start = localDay(ago(200));
    s['gap'] = await agreement('guardianship', start);
    s['guardianship'] = (
      await q<{ id: string }>(
        `INSERT INTO casework.guardianship (id, agency_id, case_id, child_person_id, status, workflow_version,
           application_status, disclosure_status, closing_completed_on, home_study_confirmed, finalised_on,
           created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'finalised', 1, 'approved', 'approved', $4, true, $4, $5, $5)
         RETURNING id`,
        [t.agencyId, s['case'], s['child'], start, t.users['caseworker']!.id],
      )
    )[0]!.id;
    await q(
      `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, begin_on, end_on, approved_end_on,
         monthly_cents, approval_on, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, ($3::date + 364), ($3::date + 364), 55000, $3, 'approved', 1, $4, $4)`,
      [t.agencyId, s['gap'], start, t.users['caseworker']!.id],
    );
  }, 300_000);

  afterAll(async () => {
    await t?.close();
  });

  it('re-entry creates the approved system suspension from the removal + 30 days (GAP4-7, GAP4-42)', async () => {
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    const removedOn = localDay(ago(10));
    const v = await view();
    expect(v.canWork).toBe(true);
    expect(v.agreement).toMatchObject({ id: s['gap'], status: 'approved' });
    expect(v.suspensions).toEqual([
      expect.objectContaining({
        reason: 'child-entered-out-of-home-care',
        source: 'system',
        status: 'approved',
        fromOn: localDay(ago(10), 30),
        approvedFromOn: localDay(ago(10), 30),
        toOn: null,
        notes: 'System generated suspension',
        editable: true,
        change: false,
      }),
    ]);
    expect(v.rail).toMatchObject({
      active: null,
      upcoming: { fromOn: localDay(ago(10), 30) },
      pending: null,
    });
    s['system'] = v.suspensions[0].id;
    expect(removedOn < v.suspensions[0].fromOn).toBe(true);
    const steps = (
      await api()
        .get(`/api/v1/casework/guardianships/${s['guardianship']}/steps`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as { steps: { key: string; status: string; available: boolean; locked: boolean }[] };
    expect(steps.steps.find((x) => x.key === 'suspension')).toMatchObject({
      status: 'approved',
      available: true,
      locked: false,
    });
  });

  it('refuses the placement while no approved suspension covers its start (GAP4-4, Q11)', async () => {
    s['placedAt'] = ago(9.5);
    const refused = await place(s['placedAt']);
    expect(refused.status).toBe(422);
    expect(refused.body.details[0]).toMatchObject({
      code: 'OVERLAPS_SUBSIDY',
      message:
        'Placement date is overlapping with the guardianship agreement date. Check and correct the placement date or the guardianship suspension to proceed with the placement.',
    });
  });

  it('the worker moves the start to the placement date and sends it; the old dates stay in force (GAP4-8, GAP4-9, GAP4-11)', async () => {
    const placedOn = localDay(s['placedAt']!);
    const unchanged = await change(s['system']!, {
      reason: 'child-entered-out-of-home-care',
      fromOn: localDay(ago(10), 30),
      notes: 'System generated suspension',
    });
    expect(unchanged.status).toBe(422);
    expect(unchanged.body.details[0].code).toBe('suspension-unchanged');
    const otherReason = await change(s['system']!, { reason: 'other', fromOn: placedOn });
    expect(otherReason.status).toBe(422);
    const sent = await change(s['system']!, {
      reason: 'child-entered-out-of-home-care',
      fromOn: placedOn,
      notes: 'System generated suspension',
    });
    expect(sent.status).toBe(200);
    expect(await row(s['system']!)).toMatchObject({
      status: 'review',
      from_on: placedOn,
      approved_from_on: localDay(ago(10), 30),
    });
    const v = await view();
    expect(v.suspensions[0]).toMatchObject({ status: 'review', editable: false, change: true });
    expect(v.rail.pending).toMatchObject({ fromOn: placedOn, change: true });
    // With the supervisor: no second change, and the placement is still refused (Q11).
    expect(
      (await change(s['system']!, { reason: 'child-entered-out-of-home-care', fromOn: placedOn })).status,
    ).toBe(422);
    expect((await place(s['placedAt']!)).status).toBe(422);
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-suspension')!;
    expect(item.title).toBe(`Guardianship suspension review · ${s['caseNumber']}`);
    expect(item.link).toBe(`/app/casework/cases/${s['case']}/subsidy-suspensions/${s['system']}`);
    const at = await api()
      .get(`/api/v1/finance/subsidy-suspensions/${s['system']}`)
      .set(await as('supervisor'))
      .expect(200);
    expect(at.body).toMatchObject({ caseId: s['case'], childPersonId: s['child'], program: 'guardianship' });
    expect((await view('guardianship', 'supervisor')).suspensions[0].approval).toBeTruthy();
  });

  it('the supervisor approves and the placement goes through (GAP4-12, GAP4-17, GAP4-25)', async () => {
    expect((await decideIt('return')).status).toBe(422);
    expect((await decideIt('approve')).status).toBe(201);
    const placedOn = localDay(s['placedAt']!);
    expect(await row(s['system']!)).toMatchObject({ status: 'approved', approved_from_on: placedOn });
    expect((await view()).suspensions[0]).toMatchObject({ status: 'approved', editable: true });
    s['placement'] = await approvedPlacement(t, api, as, s['removal']!, s['placedAt']!);
    const v = await view();
    expect(v.rail.active).toMatchObject({ fromOn: placedOn, toOn: null });
    expect(v.rail.active.days).toBeGreaterThanOrEqual(9);
  });

  it('the end date: not while placed, not before the exit; a denied change keeps the approved dates (GAP4-33)', async () => {
    const body = (toOn: string) => ({
      reason: 'child-entered-out-of-home-care',
      fromOn: localDay(s['placedAt']!),
      toOn,
      notes: 'System generated suspension',
    });
    const inCare = await change(s['system']!, body(localDay(ago(1))));
    expect(inCare.status).toBe(422);
    expect(inCare.body.details[0]).toMatchObject({ code: 'suspension-child-in-care', field: 'toOn' });
    // The child goes home: the exit is after the agreement start, which bounds only the exit from
    // the care the agreement follows, not a re-entry (increment 286, found by the live walk).
    const exitAt = ago(2);
    const placementUrl = `/api/v1/casework/placements/${s['placement']}`;
    const options = (
      await api()
        .get(`${placementUrl}/exit-options`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(options.agreementStartOn).toBeNull();
    await api()
      .post(`${placementUrl}/transitions/request-exit`)
      .set(await as('caseworker'))
      .send({
        exitAt,
        exitType: 'permanently-leaving',
        exitReason: 'reunification',
        luggage: { had: 'yes' },
        justification: 'SYN: home with the guardians again.',
      })
      .expect(201);
    expect((await decide(api, as, 'casework.placement-exit')).status).toBe(201);
    expect(
      (
        await q<{ status: string }>(`SELECT status FROM casework.placement WHERE id = $1`, [s['placement']])
      )[0],
    ).toMatchObject({ status: 'ended' });
    const exitOn = localDay(exitAt);
    const early = await change(s['system']!, body(localDay(exitAt, -1)));
    expect(early.status).toBe(422);
    expect(early.body.details[0].code).toBe('suspension-end-before-exit');
    expect((await change(s['system']!, body(exitOn))).status).toBe(200);
    expect((await decideIt('return', 'SYN: confirm the return date first')).status).toBe(201);
    expect(await row(s['system']!)).toMatchObject({
      status: 'approved',
      from_on: localDay(s['placedAt']!),
      to_on: null,
      approved_to_on: null,
      decision_note: 'SYN: confirm the return date first',
    });
    expect((await change(s['system']!, body(exitOn))).status).toBe(200);
    expect((await decideIt('approve')).status).toBe(201);
    expect(await row(s['system']!)).toMatchObject({ status: 'approved', approved_to_on: exitOn });
    const v = await view();
    expect(v.suspensions[0]).toMatchObject({ editable: false, toOn: exitOn });
    expect(v.rail).toEqual({ active: null, upcoming: null, pending: null });
    // GAP4-36: an ended, approved suspension has no Edit.
    expect((await change(s['system']!, body(localDay(ago(0))))).status).toBe(422);
    const audit = await q<{ action: string }>(
      `SELECT action FROM audit.audit_event WHERE action LIKE 'finance.subsidy-suspension-%' ORDER BY occurred_at`,
    );
    expect(audit.map((a) => a.action)).toEqual([
      'finance.subsidy-suspension-submitted',
      'finance.subsidy-suspension-approved',
      'finance.subsidy-suspension-submitted',
      'finance.subsidy-suspension-change-denied',
      'finance.subsidy-suspension-submitted',
      'finance.subsidy-suspension-approved',
    ]);
  });

  it('a manual suspension: not the system reason, no overlap, denied with a reason (GAP4-36)', async () => {
    const post = async (body: Record<string, unknown>, who = 'caseworker') =>
      api()
        .post(`/api/v1/finance/subsidy-agreements/${s['gap']}/suspensions`)
        .set(await as(who))
        .send(body);
    const today = localDay(ago(0));
    expect((await post({ reason: 'child-entered-out-of-home-care', fromOn: today })).status).toBe(422);
    const overlap = await post({ reason: 'caregiver-request', fromOn: localDay(ago(3)) });
    expect(overlap.status).toBe(422);
    expect(overlap.body.details[0].code).toBe('suspension-overlap');
    expect((await post({ reason: 'caregiver-request', fromOn: today }, 'supervisor')).status).toBe(403);
    const made = await post({ reason: 'caregiver-request', fromOn: today, notes: 'SYN: family travel' });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ status: 'review', source: 'worker' });
    expect((await decideIt('return', 'SYN: no written request on file')).status).toBe(201);
    const v = await view();
    expect(v.suspensions.find((x: { id: string }) => x.id === made.body.id)).toMatchObject({
      status: 'denied',
      editable: true,
      decisionNote: 'SYN: no written request on file',
    });
  });

  it('an adoption agreement is suspended the same way, with its own inbox title', async () => {
    const adp = await agreement('adoption', localDay(ago(100)));
    const made = await api()
      .post(`/api/v1/finance/subsidy-agreements/${adp}/suspensions`)
      .set(await as('caseworker'))
      .send({ reason: 'child-left-caregiver-home', fromOn: localDay(ago(1)) });
    expect(made.status).toBe(201);
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-suspension')!;
    expect(item.title).toBe(`Adoption suspension review · ${s['caseNumber']}`);
    expect((await decide(api, as, 'finance.subsidy-suspension')).status).toBe(201);
    expect((await view('adoption')).suspensions[0]).toMatchObject({ status: 'approved', editable: true });
  });
});
