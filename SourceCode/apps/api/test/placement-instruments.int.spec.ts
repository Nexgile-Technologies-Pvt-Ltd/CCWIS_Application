import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { caseView, openCase } from './oohc-flow.js';
import { homeHealth, meetingReferral, placementNotice, placementRequest } from './placement-answers.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increments 209–210: the placement instruments through the increment 201 lifecycle — the
 * facilitated meeting referral (Placement Change/Stability raises the Placement Request follow-up on
 * save, once; accepted, the supervisor assigns a facilitator from a facilitation unit, owner decision
 * Q3), the placement request, the home health report (a reassessment due in N days on approval) and
 * the placement notice (a saved entry raises the out-of-home safety assessment, on both cases).
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = { id: string; template: string; status: string; version: number; formKey?: string };
const EVENT = 'workflow.AssessmentFollowUp.Raised.v1';

describe.skipIf(!url)('placement instruments (increments 209, 210)', { timeout: 240_000 }, () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const s: Record<string, string> = {};
  const svc = '/api/v1/casework';
  const post = async (path: string, body: object, expected: number, who = 'caseworker') =>
    api()
      .post(path)
      .set(await as(who))
      .send(body)
      .expect((r) => status(r, expected));

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        facilitator: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Placementsyn');
    const [inv] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT i.id FROM investigation.investigation i JOIN casework.service_case c ON c.report_id = i.report_id
        WHERE c.id = $1`,
      [opened.caseId],
    );
    // The meeting facilitation unit, the facilitator's home unit.
    const [unit] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `INSERT INTO platform.org_unit (id, agency_id, level, name, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'unit', 'SYN Facilitation Unit', $2, $2) RETURNING id`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    await tenantQuery(t.pool, t.agencyId, `UPDATE authz.app_user SET home_org_unit_id = $1 WHERE id = $2`, [
      unit!.id,
      t.users['facilitator']!.id,
    ]);
    Object.assign(s, { case: opened.caseId, child: opened.child, cps: inv!.id, unit: unit!.id });
  });

  afterAll(async () => {
    await t?.close();
  });

  const items = async () => (await caseView(api, as, s['case']!)).assessments.items as Item[];
  const item = async (id: string) => (await items()).find((i) => i.id === id)!;
  const accept = async (id: string) =>
    (
      await post(
        `${svc}/assessments/${id}/review`,
        { status: 'accepted', comments: 'SYN' },
        201,
        'supervisor',
      )
    ).body as { status: string; assign?: { responsibility: string } };
  const followUps = async (recordId: string) =>
    tenantQuery<{ payload: Record<string, string> }>(
      t.pool,
      t.agencyId,
      `SELECT payload FROM audit.outbox_event WHERE event_name = $1 AND aggregate_id = $2 ORDER BY occurred_at`,
      [EVENT, recordId],
    );
  const raised = async (recordId: string, followUp: string) =>
    (await followUps(recordId)).filter((r) => r.payload['followUp'] === followUp);

  it('serves the four forms for their templates; the referral and the request are steppers', async () => {
    const templates = (await caseView(api, as, s['case']!)).assessments.templates as { template: string }[];
    for (const key of [
      'facilitated-meeting-referral',
      'placement-request-attachment-a',
      'home-health-report',
      'placement-entry-exit-notification',
    ])
      expect(templates.map((x) => x.template)).toContain(key);
    for (const [key, stepper] of [
      ['assessment.meeting-referral', true],
      ['assessment.placement-request', true],
      ['assessment.home-health', undefined],
      ['assessment.placement-notice', undefined],
    ] as const) {
      const form = await api()
        .get(`/api/v1/work/forms/${key}`)
        .set(await as('caseworker'))
        .expect(200);
      expect(form.body.definition.stepper, key).toBe(stepper);
    }
  });

  it('meeting referral: Placement Change raises the Placement Request once; accepted, a facilitator is assigned', async () => {
    const answers = meetingReferral(s['child']!);
    const draft = await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'facilitated-meeting-referral', answers, draft: true },
      201,
    );
    const id = draft.body.id as string;
    expect(await raised(s['case']!, 'placement-request')).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ assessmentId: id, template: 'facilitated-meeting-referral' }),
      }),
    ]);
    // Saving the same answers again raises nothing more.
    // The version is read before the next request starts (supertest runs one request per server start).
    const headers = { ...(await as('caseworker')), 'If-Match': String((await item(id)).version) };
    await api()
      .put(`${svc}/assessments/${id}`)
      .set(headers)
      .send({ answers })
      .expect((r) => status(r, 200));
    expect(await raised(s['case']!, 'placement-request')).toHaveLength(1);
    await post(`${svc}/assessments/${id}/submit`, {}, 201);
    expect(await item(id)).toMatchObject({ status: 'submitted', formKey: 'assessment.meeting-referral' });
    // Only the supervisor assigns, and only once the referral is accepted.
    await api()
      .get(`${svc}/assessments/${id}/facilitator-options`)
      .set(await as('caseworker'))
      .expect(403);
    await api()
      .get(`${svc}/assessments/${id}/facilitator-options`)
      .set(await as('supervisor'))
      .expect((r) => status(r, 422));
    expect(await accept(id)).toMatchObject({
      status: 'approved',
      assign: { responsibility: 'meeting-facilitator' },
    });
    const options = (
      await api()
        .get(`${svc}/assessments/${id}/facilitator-options`)
        .set(await as('supervisor'))
        .expect(200)
    ).body as { units: { id: string }[]; workers: { id: string; homeUnitId: string | null }[] };
    expect(options.units.map((u) => u.id)).toContain(s['unit']);
    expect(options.workers).toContainEqual(
      expect.objectContaining({ id: t.users['facilitator']!.id, homeUnitId: s['unit'] }),
    );
    const path = `${svc}/assessments/${id}/facilitator`;
    const wrongUnit = await post(
      path,
      { unitId: s['unit'], userId: t.users['caseworker']!.id },
      422,
      'supervisor',
    );
    expect(wrongUnit.body.details[0]).toMatchObject({ field: 'userId', code: 'OUT_OF_SCOPE' });
    const done = await post(
      path,
      { unitId: s['unit'], userId: t.users['facilitator']!.id },
      201,
      'supervisor',
    );
    expect(done.body).toMatchObject({ responsibility: 'meeting-facilitator', unitId: s['unit'] });
    const assigned = await tenantQuery<{ responsibility: string; ended_at: Date | null }>(
      t.pool,
      t.agencyId,
      `SELECT responsibility, ended_at FROM workflow.case_assignment WHERE record_id = $1 AND user_id = $2`,
      [s['case'], t.users['facilitator']!.id],
    );
    expect(assigned).toEqual([{ responsibility: 'meeting-facilitator', ended_at: null }]);
    const audited = await tenantQuery<{ after: Record<string, string> }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'casework.assessment-facilitator-assigned' AND entity_id = $1`,
      [s['case']],
    );
    expect(audited[0]?.after).toMatchObject({ assessmentId: id, unitId: s['unit'] });
    // The worker keeps the case: the facilitator is assigned alongside.
    const workers = await tenantQuery<{ n: string }>(
      t.pool,
      t.agencyId,
      `SELECT count(*) AS n FROM workflow.case_assignment WHERE record_id = $1 AND ended_at IS NULL`,
      [s['case']],
    );
    expect(Number(workers[0]!.n)).toBeGreaterThan(1);
  });

  it('placement request: submitted and approved; no accept assignment for it', async () => {
    const sent = await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'placement-request-attachment-a', answers: placementRequest(s['child']!) },
      201,
    );
    const accepted = await accept(sent.body.id);
    expect(accepted).toEqual(expect.objectContaining({ status: 'approved' }));
    expect(accepted.assign).toBeUndefined();
    await post(
      `${svc}/assessments/${sent.body.id}/facilitator`,
      { unitId: s['unit'], userId: t.users['facilitator']!.id },
      422,
      'supervisor',
    );
    expect(await item(sent.body.id)).toMatchObject({
      status: 'approved',
      formKey: 'assessment.placement-request',
    });
  });

  it('home health report: the reassessment follow-up is raised on approval, due in N days', async () => {
    const sent = await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'home-health-report', answers: homeHealth(s['child']!, 30) },
      201,
    );
    expect(await raised(s['case']!, 'home-health-reassessment')).toHaveLength(0);
    await accept(sent.body.id);
    const [fact] = await raised(s['case']!, 'home-health-reassessment');
    const due = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    expect(fact?.payload).toMatchObject({ assessmentId: sent.body.id, dueOn: due });
  });

  it('placement notice: a saved entry raises the out-of-home safety assessment on both cases; an exit does not', async () => {
    const cps = `/api/v1/investigation/cases/${s['cps']}/assessments`;
    const cpsDraft = await post(
      cps,
      {
        type: 'placement-entry-exit-notification',
        answers: placementNotice(s['child']!, 'entry'),
        draft: true,
      },
      201,
    );
    expect(await raised(s['cps']!, 'out-of-home-safety-assessment')).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ assessmentId: cpsDraft.body.id, recordType: 'investigation' }),
      }),
    ]);
    const before = (await raised(s['case']!, 'out-of-home-safety-assessment')).length;
    await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'placement-entry-exit-notification', answers: placementNotice(s['child']!, 'exit') },
      201,
    );
    expect(await raised(s['case']!, 'out-of-home-safety-assessment')).toHaveLength(before);
    const entry = await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'placement-entry-exit-notification', answers: placementNotice(s['child']!, 'entry') },
      201,
    );
    expect(await raised(s['case']!, 'out-of-home-safety-assessment')).toHaveLength(before + 1);
    await accept(entry.body.id);
    // Approval raises no second fact (it is a save follow-up).
    expect(await raised(s['case']!, 'out-of-home-safety-assessment')).toHaveLength(before + 1);
    expect(await item(entry.body.id)).toMatchObject({
      status: 'approved',
      formKey: 'assessment.placement-notice',
    });
  });
});
