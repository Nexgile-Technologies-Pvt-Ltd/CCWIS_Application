import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_YES, MFIRA, NO_DANGERS, REASSESSMENT } from './assessment-answers.js';
import { caseView, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 211: the four rebuilt safety and risk instruments on a service case — each one submitted
 * with its result worked out by its decision tables and approved by the supervisor: the family risk
 * assessment (discretionary override one level up), the reassessment (the mismatch explanation, and
 * a planned Close raising the in-home safety assessment follow-up as an outbox fact on approval), the
 * in-home safety assessment (safe) and the out-of-home one (unsafe, with the unsafe context).
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = { id: string; template: string; status: string; result: string | null; formKey?: string };

describe.skipIf(!url)('safety and risk instruments (increment 211)', { timeout: 240_000 }, () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const s: Record<string, string> = {};

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Instrumentsrisk');
    Object.assign(s, { case: opened.caseId, child: opened.child });
    // Both program areas, so the in-home and the out-of-home safety assessments are offered.
    for (const area of ['in-home-services', 'out-of-home'])
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO person.program_assignment (id, agency_id, person_id, record_type, record_id, program_area,
           start_on, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, 'casework.service-case', $3, $4, current_date - 1, $5, $5)`,
        [t.agencyId, s['child'], s['case'], area, t.users['caseworker']!.id],
      );
  });

  afterAll(async () => {
    await t?.close();
  });

  const items = async () => (await caseView(api, as, s['case']!)).assessments.items as Item[];
  const submit = async (template: string, answers: object, expected: number) =>
    api()
      .post(`/api/v1/casework/cases/${s['case']}/assessments`)
      .set(await as('caseworker'))
      .send({ template, answers })
      .expect((r) => status(r, expected));
  const accept = async (id: string, extra: object = {}) =>
    api()
      .post(`/api/v1/casework/assessments/${id}/review`)
      .set(await as('supervisor'))
      .send({ status: 'accepted', comments: 'SYN review', ...extra })
      .expect((r) => status(r, 201));
  const followUps = async () =>
    tenantQuery<{ payload: Record<string, string> }>(
      t.pool,
      t.agencyId,
      `SELECT payload FROM audit.outbox_event WHERE event_name = 'workflow.AssessmentFollowUp.Raised.v1'
         AND aggregate_id = $1`,
      [s['case']],
    );

  it('serves the rebuilt forms for the four templates', async () => {
    const templates = (await caseView(api, as, s['case']!)).assessments.templates as {
      template: string;
      offered: boolean;
    }[];
    for (const key of ['mfira', 'md-family-risk-reassessment', 'safe-c', 'safe-c-ohp'])
      expect(
        templates.find((x) => x.template === key),
        key,
      ).toMatchObject({ offered: true });
    const form = await api()
      .get('/api/v1/work/forms/assessment.family-risk')
      .set(await as('caseworker'))
      .expect(200);
    expect(form.body.definition.stepper).toBe(true);
    expect(form.body.definition.scoring.resolved.points.key).toBe('assessment.family-risk-points');
  });

  it('family risk assessment: a discretionary override raises the scored level; approved with the reviewed date', async () => {
    await submit('mfira', { ...MFIRA, discretionary: 'yes' }, 422); // the reason is required
    const sent = await submit(
      'mfira',
      { ...MFIRA, discretionary: 'yes', discretionaryReason: 'SYN reason' },
      201,
    );
    const item = (await items()).find((i) => i.id === sent.body.id)!;
    expect(item).toMatchObject({ result: 'high', status: 'submitted', formKey: 'assessment.family-risk' });
    await accept(sent.body.id, { reviewedOn: '2026-11-04' });
    expect((await items()).find((i) => i.id === sent.body.id)).toMatchObject({ status: 'approved' });
  });

  it('reassessment: the mismatch needs an explanation; a planned Close raises the follow-up on approval', async () => {
    const refused = await submit(
      'md-family-risk-reassessment',
      { ...REASSESSMENT, plannedAction: 'continue' },
      422,
    );
    expect(refused.body.details[0]).toMatchObject({ field: 'mismatchReason', code: 'REQUIRED' });
    const sent = await submit(
      'md-family-risk-reassessment',
      { ...REASSESSMENT, plannedAction: 'close' },
      201,
    );
    expect((await items()).find((i) => i.id === sent.body.id)).toMatchObject({ result: 'low' });
    expect(await followUps()).toHaveLength(0); // raised on approval, not on submission
    await accept(sent.body.id);
    const raised = await followUps();
    expect(raised.map((r) => r.payload)).toEqual([
      expect.objectContaining({
        assessmentId: sent.body.id,
        template: 'md-family-risk-reassessment',
        followUp: 'in-home-safety-assessment',
        recordType: 'casework.service-case',
      }),
    ]);
  });

  it('in-home safety assessment: all influences No is safe; approved', async () => {
    const answers = {
      ...NO_DANGERS,
      children: [{ child: s['child'] }],
      initiatedOn: '2026-11-04T09:00',
      completedOn: '2026-11-04T10:00',
      pcCaregiverComments: 'SYN: the caregiver engages with the plan.',
    };
    // A danger answered Yes needs its plan row and the signers (the decision table needs them signed).
    const refused = await submit('safe-c', { ...answers, d11: 'yes', d11Comment: 'SYN' }, 422);
    expect(refused.body.details.map((d: { field: string }) => d.field)).toContain('signers');
    const sent = await submit('safe-c', answers, 201);
    expect((await items()).find((i) => i.id === sent.body.id)).toMatchObject({
      result: 'safe',
      formKey: 'assessment.safety-in-home',
    });
    await accept(sent.body.id);
  });

  it('out-of-home safety assessment: any influence NO is unsafe with its context; approved', async () => {
    const answers = {
      ...ALL_YES,
      children: [{ child: s['child'], resource: 'SYN resource home', address: '1 SYN Street' }],
      placementContext: 'current',
      signatureObtained: 'yes',
      signatureObtainedOn: '2026-11-04',
      completedOn: '2026-11-04T10:00',
    };
    await submit('safe-c-ohp', { ...answers, s12: 'no' }, 422); // the unsafe context is required
    const sent = await submit(
      'safe-c-ohp',
      { ...answers, s12: 'no', unsafeContext: 'whereabouts-unknown' },
      201,
    );
    expect((await items()).find((i) => i.id === sent.body.id)).toMatchObject({
      result: 'unsafe',
      formKey: 'assessment.safety-out-of-home',
    });
    await accept(sent.body.id);
    expect((await items()).find((i) => i.id === sent.body.id)).toMatchObject({ status: 'approved' });
  });
});
