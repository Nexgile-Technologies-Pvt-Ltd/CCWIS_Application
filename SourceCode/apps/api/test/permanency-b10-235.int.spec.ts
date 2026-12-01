import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedPlacement, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { answerPlanQuestions, B10_ANSWERS } from './permanency-b10.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 235 (spec part B, B10; part A OOH-34 to OOH-36): the permanency plan as the
 * walkthrough shows it. Parent 1 and Parent 2, the read-only removal date, TPR status and dates
 * from the court, the ten questions saved as a draft and needed to submit, APPROVE / REJECT from
 * the record page, the plan review due date and status, the review history with the supervisor
 * step, End Date / End Reason / Achieved Date in the plan form, and the audit log. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(iso));

interface PlanView {
  id: string;
  version: number;
  status: string;
  parent1Name: string | null;
  parent2Name: string | null;
  removalDate: string | null;
  tpr: { status: string; parent1: { effectiveOn: string } | null; parent2: unknown };
  reviewDueOn: string | null;
  reviewStatus: string;
  approval: { id: string; version: number } | null;
  checks: { key: string; met: boolean; detail: string }[];
  reviews: {
    status: string;
    submittedByName: string | null;
    submittedOn: string;
    reviewedByName: string | null;
    decidedOn: string | null;
    approval: { id: string; version: number } | null;
    remainsAppropriate: boolean;
  }[];
  endedOn: string | null;
  endReason: string | null;
  achievedOn: string | null;
  lastReviewedOn: string | null;
}

describe.skipIf(!url)('Increment 235: the B10 permanency plan', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const plans = async (who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as(who))
        .expect(200)
    ).body as PlanView[];
  const body = (extra: Record<string, unknown> = {}) => ({
    childPersonId: s['child'],
    primaryGoal: 'reunification',
    concurrentGoal: 'adoption',
    goalSetOn: today(),
    ...extra,
  });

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
    const opened = await openCase(api, as, t.users, 'Planfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    // Increment 265: a permanency plan needs an approved placement.
    await approvedPlacement(t, api, as, s['removal']!, ago(9));
  });

  afterAll(async () => {
    await t?.close();
  });

  it('Parent 1 is a person of the case, other than the child; Parent 2 differs from Parent 1', async () => {
    const post = async (extra: Record<string, unknown>, status: number) =>
      api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .send(body(extra))
        .expect(status);
    expect((await post({ parent1PersonId: s['child'] }, 422)).body.details[0].field).toBe('parent1PersonId');
    expect(
      (await post({ parent1PersonId: '01900000-0000-7000-8000-000000000235' }, 422)).body.details[0].code,
    ).toBe('NOT_A_MEMBER');
    expect(
      (await post({ parent1PersonId: s['parent'], parent2PersonId: s['parent'] }, 422)).body.details[0].code,
    ).toBe('SAME_PERSON');
    s['plan'] = (await post({ parent1PersonId: s['parent'] }, 201)).body.id;
    const [p] = await plans();
    expect(p).toMatchObject({ parent1Name: expect.any(String), parent2Name: null, status: 'draft' });
    // Removal Date (read-only): the child's removal, in the agency's time zone.
    expect(p!.removalDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(p!.tpr).toEqual({ status: 'none', parent1: null, parent2: null });
    expect(p!.reviewStatus).toBe('not-applicable');
  });

  it('SAVE keeps a partial draft of the ten questions; SUBMIT needs them all', async () => {
    let [p] = await plans();
    expect(p!.checks.find((c) => c.key === 'questions-answered')).toMatchObject({
      met: false,
      detail: '20 answers or explanations still missing',
    });
    const put = async (answers: object, version: number, status = 200) =>
      api()
        .put(`/api/v1/casework/permanency/${s['plan']}/questions`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send({ answers })
        .expect(status);
    await put({ q1: 'yes', q1Explanation: 'SYN: the placement is near the family.' }, p!.version);
    [p] = await plans();
    expect(p!.checks.find((c) => c.key === 'questions-answered')?.detail).toBe(
      '18 answers or explanations still missing',
    );
    await api()
      .post(`/api/v1/casework/permanency/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    await answerPlanQuestions(api, await as('caseworker'), s['case']!, s['plan']!);
    [p] = await plans();
    expect(p!.checks.every((c) => c.met)).toBe(true);
    await api()
      .post(`/api/v1/casework/permanency/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
  });

  it('"Permanency plan review": the supervisor sees APPROVE / REJECT on the page; REJECT returns it', async () => {
    expect((await plans('caseworker'))[0]!.approval).toBeNull();
    const [p] = await plans('supervisor');
    expect(p!.approval).toMatchObject({ id: expect.any(String), version: expect.any(Number) });
    // REJECT is the queue's return, with the supervisor's note.
    await api()
      .post(`/api/v1/work/approvals/${p!.approval!.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(p!.approval!.version))
      .send({ decision: 'return', note: 'SYN: add the second parent if known.' })
      .expect(201);
    let [back] = await plans();
    expect(back).toMatchObject({ status: 'returned', approval: null });
    await api()
      .post(`/api/v1/casework/permanency/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.permanency-plan')).status).toBe(201);
    [back] = await plans();
    expect(back!.status).toBe('approved');
    // PLAN REVIEW DUE DATE and STATUS: the 180-day review timer.
    expect(back!.reviewDueOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(back!.reviewDueOn! > today()).toBe(true);
    expect(back!.reviewStatus).toBe('due');
  });

  it('TPR status and dates come from the court for Parent 1', async () => {
    await api()
      .post(`/api/v1/court/cases/${s['case']}/parental-rights`)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        parentPersonId: s['parent'],
        status: 'terminated',
        effectiveOn: dayOf(ago(3)),
      })
      .expect(201);
    const [p] = await plans();
    expect(p!.tpr).toMatchObject({ status: 'all', parent1: { effectiveOn: dayOf(ago(3)) }, parent2: null });
  });

  it('review history: the worker submits, the supervisor rejects or approves; one review waits at a time', async () => {
    const review = async (status: number, remainsAppropriate = true) =>
      api()
        .post(`/api/v1/casework/permanency/${s['plan']}/reviews`)
        .set(await as('caseworker'))
        .send({ reviewedOn: today(), remainsAppropriate, progress: 'SYN: visits weekly; school stable.' })
        .expect(status);
    await review(201);
    await review(422);
    let [p] = await plans('supervisor');
    expect(p!.reviewStatus).toBe('submitted');
    expect(p!.reviews[0]).toMatchObject({
      status: 'submitted',
      submittedByName: expect.any(String),
      submittedOn: today(),
      reviewedByName: null,
      decidedOn: null,
      approval: { id: expect.any(String) },
    });
    // The worker cannot decide their own review on the page.
    expect((await plans())[0]!.reviews[0]!.approval).toBeNull();
    expect((await decide(api, as, 'casework.permanency-review', 'return')).status).toBe(201);
    [p] = await plans();
    expect(p!.reviews[0]).toMatchObject({ status: 'returned', reviewedByName: expect.any(String) });
    expect(p!.lastReviewedOn).toBeNull();
    await review(201);
    expect((await decide(api, as, 'casework.permanency-review')).status).toBe(201);
    [p] = await plans();
    expect(p!.reviews.map((r) => r.status)).toEqual(['approved', 'returned']);
    expect(p!.reviews[0]).toMatchObject({ decidedOn: today(), remainsAppropriate: true });
    expect(p!.lastReviewedOn).toBe(today());
    expect(p!.reviewStatus).toBe('due');
  });

  it('End Date, End Reason and Achieved Date from the plan form; the audit log shows the changes', async () => {
    await api()
      .post(`/api/v1/casework/permanency/${s['plan']}/transitions/end`)
      .set(await as('caseworker'))
      .send({ endedOn: dayOf(ago(400)), endReason: 'achieved' })
      .expect(422);
    await api()
      .post(`/api/v1/casework/permanency/${s['plan']}/transitions/end`)
      .set(await as('caseworker'))
      .send({ endedOn: today(), endReason: 'achieved', achievedOn: today() })
      .expect(201);
    const [p] = await plans();
    expect(p).toMatchObject({
      status: 'ended',
      endedOn: today(),
      endReason: 'achieved',
      achievedOn: today(),
      reviewStatus: 'not-applicable',
      reviewDueOn: null,
    });
    const log = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/permanency/audit-log`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as { record: string; action: string; by: string; changes: { field: string; to: string }[] }[];
    expect(log.some((e) => e.record === 'Permanency plan' && e.action === 'insert')).toBe(true);
    expect(log.some((e) => e.record === 'Plan review' && e.action === 'insert')).toBe(true);
    expect(log.some((e) => e.changes.some((c) => c.field === 'Status' && c.to === 'ended'))).toBe(true);
    expect(log.every((e) => typeof e.by === 'string')).toBe(true);
  });

  it('APPLA is for youth 14 and over (the child here is younger)', async () => {
    const draft = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .send(
          body({
            primaryGoal: 'appla',
            concurrentGoal: 'adoption',
            justification: 'SYN: no relative or adoptive home was found.',
            parent1PersonId: s['parent'],
          }),
        )
        .expect(201)
    ).body;
    await answerPlanQuestions(api, await as('caseworker'), s['case']!, draft.id);
    const [p] = await plans();
    expect(p!.checks.find((c) => c.key === 'goals-recorded')).toMatchObject({
      met: false,
      detail: 'This goal needs the child to be at least 14',
    });
    expect(B10_ANSWERS['q10Explanation']).toMatch(/^SYN/);
  });
});
