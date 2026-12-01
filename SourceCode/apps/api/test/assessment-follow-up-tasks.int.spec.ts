import { CANS_OHP, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_YES, NO_DANGERS, REASSESSMENT } from './assessment-answers.js';
import { instrumentAnswers, SIGNATURE } from './instrument-answers.js';
import { caseView, openCase } from './oohc-flow.js';
import { homeHealth, meetingReferral, placementNotice } from './placement-answers.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 205 (A-19): every follow-up fact (`workflow.AssessmentFollowUp.Raised.v1`) becomes a
 * due item (a workflow timer) on the case: in the case's "What is due" and assessment follow-ups,
 * in the worker's work queue, with a notification; it is done when the follow-up assessment is
 * saved or approved (`assessment.follow-up-template`). Each of today's raisers, and the behavioural
 * health entry on the person record (the CANS reminder). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Timer = { key: string; label: string; status: string; owner_user_id: string | null; due_at: Date };
type FollowUp = { key: string; followUp: string; template: string; status: string; raisedBy: string | null };
type QueueItem = { kind: string; title: string; recordId: string };
const DAY = 86_400_000;

describe.skipIf(!url)('follow-up due items (increment 205)', { timeout: 300_000 }, () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const s: Record<string, string> = {};
  const svc = '/api/v1/casework';
  const cps = () => `/api/v1/investigation/cases/${s['cps']}`;
  const post = async (path: string, body: object, expected: number, who = 'caseworker') =>
    api()
      .post(path)
      .set(await as(who))
      .send(body)
      .expect((r) => status(r, expected));
  const assign = (personId: string, recordType: string, recordId: string, area: string) =>
    tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO person.program_assignment (id, agency_id, person_id, record_type, record_id, program_area,
         start_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, current_date - 1, $6, $6)`,
      [t.agencyId, personId, recordType, recordId, area, t.users['caseworker']!.id],
    );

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
    const opened = await openCase(api, as, t.users, 'Followupsyn');
    const [inv] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT i.id FROM investigation.investigation i JOIN casework.service_case c ON c.report_id = i.report_id
        WHERE c.id = $1`,
      [opened.caseId],
    );
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent, cps: inv!.id });
    // In-home and out-of-home programs on the service case; out-of-home on the CPS case.
    for (const area of ['in-home-services', 'out-of-home'])
      await assign(opened.child, 'casework.service-case', opened.caseId, area);
    await assign(opened.child, 'investigation.case', inv!.id, 'out-of-home');
  });

  afterAll(async () => {
    await t?.close();
  });

  const timers = (recordId: string, followUp: string) =>
    tenantQuery<Timer>(
      t.pool,
      t.agencyId,
      `SELECT key, label, status, owner_user_id, due_at FROM workflow.timer
        WHERE record_id = $1 AND key LIKE $2 ORDER BY created_at`,
      [recordId, `assessment-follow-up:${followUp}:%`],
    );
  const submit = async (template: string, answers: object, draft = false) =>
    (await post(`${svc}/cases/${s['case']}/assessments`, { template, answers, draft }, 201)).body as {
      id: string;
    };
  const accept = (id: string) =>
    post(`${svc}/assessments/${id}/review`, { status: 'accepted', signature: SIGNATURE }, 201, 'supervisor');
  const caseFollowUps = async () => (await caseView(api, as, s['case']!)).assessments.followUps as FollowUp[];
  const queue = async () => {
    const r = await api()
      .get('/api/v1/work/queue')
      .set(await as('caseworker'))
      .expect(200);
    return r.body.groups as Record<string, QueueItem[]>;
  };
  const queued = async (title: string) =>
    Object.values(await queue())
      .flat()
      .filter((i) => i.kind === 'timer' && i.title.startsWith(title));

  it('reassessment Close → in-home safety assessment: due item, case lists, queue, notification; done on approval', async () => {
    const sent = await submit('md-family-risk-reassessment', { ...REASSESSMENT, plannedAction: 'close' });
    expect(await timers(s['case']!, 'in-home-safety-assessment')).toHaveLength(0);
    await accept(sent.id);
    const [due] = await timers(s['case']!, 'in-home-safety-assessment');
    expect(due).toMatchObject({
      key: `assessment-follow-up:in-home-safety-assessment:${sent.id}`,
      status: 'open',
      owner_user_id: t.users['caseworker']!.id,
    });
    expect(due!.label).toMatch(/^In-home safety assessment · /);
    // `assessment.follow-up-due`: 5 days, at the end of the agency's day.
    const days = (due!.due_at.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(4);
    expect(days).toBeLessThan(6.1);
    const view = await caseView(api, as, s['case']!);
    expect((view.timers as { key: string }[]).map((x) => x.key)).toContain(due!.key);
    expect(view.assessments.followUps).toContainEqual(
      expect.objectContaining({ followUp: 'in-home-safety-assessment', template: 'safe-c', status: 'open' }),
    );
    expect(await queued('In-home safety assessment')).toHaveLength(1);
    const notes = await tenantQuery<{ type: string }>(
      t.pool,
      t.agencyId,
      `SELECT type FROM notify.notification WHERE recipient_user_id = $1 AND record_id = $2`,
      [t.users['caseworker']!.id, s['case']],
    );
    expect(notes.map((n) => n.type)).toContain('assessment-follow-up');

    // Submitted is not enough (doneOn approved); the approval closes it.
    const answers = {
      ...NO_DANGERS,
      children: [{ child: s['child'] }],
      initiatedOn: '2026-11-04T09:00',
      completedOn: '2026-11-04T10:00',
      pcCaregiverComments: 'SYN: the caregiver engages with the plan.',
    };
    const safety = await submit('safe-c', answers);
    expect((await timers(s['case']!, 'in-home-safety-assessment'))[0]!.status).toBe('open');
    await accept(safety.id);
    expect((await timers(s['case']!, 'in-home-safety-assessment'))[0]!.status).toBe('satisfied');
    expect(await caseFollowUps()).toContainEqual(
      expect.objectContaining({ followUp: 'in-home-safety-assessment', status: 'done', raisedBy: sent.id }),
    );
    expect((await queue())['done']!.map((i) => i.title)).toContainEqual(
      expect.stringMatching(/^In-home safety assessment/),
    );
  });

  it('meeting referral → placement request: one due item for two saves; done when the request is saved', async () => {
    const referral = await submit('facilitated-meeting-referral', meetingReferral(s['child']!), true);
    const open = await timers(s['case']!, 'placement-request');
    expect(open).toEqual([expect.objectContaining({ status: 'open' })]);
    expect(open[0]!.key).toBe(`assessment-follow-up:placement-request:${referral.id}`);
    // A second referral raising the same follow-up adds no second open item.
    await submit('facilitated-meeting-referral', meetingReferral(s['child']!), true);
    expect(await timers(s['case']!, 'placement-request')).toHaveLength(1);
    expect(await queued('Placement request')).toHaveLength(1);
    await submit('placement-request-attachment-a', {}, true); // a draft is enough (doneOn saved)
    expect((await timers(s['case']!, 'placement-request'))[0]!.status).toBe('satisfied');
  });

  it('home health report → reassessment due on the fact’s day; the next approved report closes it and raises the next', async () => {
    const first = await submit('home-health-report', homeHealth(s['child']!, 30));
    await accept(first.id);
    const [due] = await timers(s['case']!, 'home-health-reassessment');
    const days = (due!.due_at.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(31.5); // due at the end of the agency's day, up to a day plus the UTC offset;
    const next = await submit('home-health-report', homeHealth(s['child']!, 10));
    expect((await timers(s['case']!, 'home-health-reassessment'))[0]!.status).toBe('open');
    await accept(next.id);
    const after = await timers(s['case']!, 'home-health-reassessment');
    expect(after.map((x) => x.status)).toEqual(['satisfied', 'open']);
    expect(after[1]!.key).toContain(next.id);
  });

  it('best interest "remain" → transportation plan; done when the plan is saved', async () => {
    const bid = await submit('bid-educational-placement', {
      students: [{ person: s['child'], stateStudentId: 'SYN-SSID-2', previousSchool: 'SYN Elementary' }],
      meetingOn: '2026-10-30',
      remainSocialEmotional: true,
      parentName: 'SYN Parent',
      parentRelationship: 'parent',
      participantRows: [{ first: 'SYN', last: 'Liaison', relationship: 'lea-representative' }],
      determination: 'remain',
      originSchool: 'SYN Middle School',
      caseworkerSignature: SIGNATURE,
    });
    await accept(bid.id);
    expect(await timers(s['case']!, 'transportation-plan-school-of-origin')).toEqual([
      expect.objectContaining({ status: 'open' }),
    ]);
    await submit('transportation-plan-school-of-origin', { students: [{ person: s['child'] }] }, true);
    expect((await timers(s['case']!, 'transportation-plan-school-of-origin'))[0]!.status).toBe('satisfied');
  });

  it('placement notice entry on the CPS case → out-of-home safety assessment there; done on approval', async () => {
    await post(
      `${cps()}/assessments`,
      {
        type: 'placement-entry-exit-notification',
        answers: placementNotice(s['child']!, 'entry'),
        draft: true,
      },
      201,
    );
    const [due] = await timers(s['cps']!, 'out-of-home-safety-assessment');
    expect(due).toMatchObject({ status: 'open', owner_user_id: t.users['caseworker']!.id });
    const view = (
      await api()
        .get(cps())
        .set(await as('caseworker'))
        .expect(200)
    ).body as { timers: { key: string }[]; assessmentFollowUps: FollowUp[] };
    expect(view.timers.map((x) => x.key)).toContain(due!.key);
    expect(view.assessmentFollowUps).toContainEqual(
      expect.objectContaining({ template: 'safe-c-ohp', status: 'open' }),
    );
    expect(await queued('Out-of-home safety assessment')).toHaveLength(1);
    const sent = await post(
      `${cps()}/assessments`,
      {
        type: 'safe-c-ohp',
        answers: {
          ...ALL_YES,
          children: [{ child: s['child'], resource: 'SYN resource home', address: '1 SYN Street' }],
          placementContext: 'current',
          signatureObtained: 'yes',
          signatureObtainedOn: '2026-11-04',
          completedOn: '2026-11-04T10:00',
        },
      },
      201,
    );
    expect((await timers(s['cps']!, 'out-of-home-safety-assessment'))[0]!.status).toBe('open');
    await post(`${cps()}/assessments/${sent.body.id}/review`, { status: 'accepted' }, 201, 'supervisor');
    expect((await timers(s['cps']!, 'out-of-home-safety-assessment'))[0]!.status).toBe('satisfied');
  });

  it('behavioural health on the person → the CANS reminder on each open program case, once; done when CANS is approved', async () => {
    const health = `/api/v1/persons/${s['child']}/sections/health`;
    await post(health, { type: 'medication', description: 'SYN medication' }, 201);
    expect(await timers(s['case']!, 'cans-ohp-reminder')).toHaveLength(0);
    await post(health, { type: 'behavioural-health', description: 'SYN evaluation' }, 201);
    const [ohp] = await timers(s['case']!, 'cans-ohp-reminder');
    expect(ohp).toMatchObject({
      key: `assessment-follow-up:cans-ohp-reminder:${s['child']}`,
      status: 'open',
      owner_user_id: t.users['caseworker']!.id,
    });
    expect(await timers(s['case']!, 'cans-f-reminder')).toHaveLength(1); // the in-home program
    expect(await timers(s['cps']!, 'cans-ohp-reminder')).toHaveLength(1); // the CPS case's program
    const [fact] = await tenantQuery<{ payload: Record<string, unknown> }>(
      t.pool,
      t.agencyId,
      `SELECT payload FROM audit.outbox_event WHERE event_name = 'workflow.AssessmentFollowUp.Raised.v1'
         AND aggregate_id = $1 AND payload->>'followUp' = 'cans-ohp-reminder'`,
      [s['case']],
    );
    expect(fact!.payload).toMatchObject({ assessmentId: null, personId: s['child'] });
    // A second entry adds no second reminder.
    await post(health, { type: 'behavioural-health', description: 'SYN follow-up' }, 201);
    expect(await timers(s['case']!, 'cans-ohp-reminder')).toHaveLength(1);
    const people = { 'case.persons': s['parent']!, 'case.children': s['child']! };
    const cans = await submit('cans-ohp', {
      ...instrumentAnswers(CANS_OHP, people),
      ldFamily: 2,
      beAnxiety: 3,
    });
    await accept(cans.id);
    expect((await timers(s['case']!, 'cans-ohp-reminder'))[0]!.status).toBe('satisfied');
    expect((await timers(s['case']!, 'cans-f-reminder'))[0]!.status).toBe('open');
  });
});
