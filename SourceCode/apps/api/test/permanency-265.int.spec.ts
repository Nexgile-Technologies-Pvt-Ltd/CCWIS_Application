import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ago,
  approvedPlacement,
  approvedRemoval,
  caseView,
  decide,
  exitPlacement,
  openCase,
} from './oohc-flow.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 265 (GAP1-17, GAP1-31, GAP1-45, GAP4-5, GAP4-32, ADP1-3, ADP1-12; decision Q4): no plan
 * before the child is placed; the plan review due date is the latest open removal + 180 days with
 * the overdue days, and blank once the removal ends; the approved guardianship plan proceeds into
 * guardianship planning, which needs that plan. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const TZ = 'America/Chicago';
const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const plusDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const between = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

interface PlanView {
  id: string;
  status: string;
  reviewDueOn: string | null;
  reviewStatus: string;
  reviewOverdueDays: number;
  proceed: string | null;
  decidedByName: string | null;
  questions: Record<string, unknown> | null;
}

describe.skipIf(!url)('Increment 265: permanency plan fidelity', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const removedAt = ago(200);
  const plans = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as PlanView[];
  const body = {
    primaryGoal: 'guardianship-relative',
    concurrentGoal: 'guardianship-non-relative',
    justification: 'SYN: reunification was ruled out by the court; the aunt will be guardian.',
  };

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
    const opened = await openCase(api, as, t.users, 'Duefield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!, { removedAt });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('no plan before the child is placed: "Add a placement before a permanency plan."', async () => {
    const refused = await api()
      .post(`/api/v1/casework/cases/${s['case']}/permanency`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], goalSetOn: dayOf(ago(1)), parent1PersonId: s['parent'], ...body })
      .expect(422);
    expect(refused.body.message).toBe('Add a placement before a permanency plan.');
    expect(refused.body.details[0]).toMatchObject({ field: 'childPersonId', code: 'NO_PLACEMENT' });
    s['placement'] = await approvedPlacement(t, api, as, s['removal']!, ago(199));
    s['plan'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .send({ childPersonId: s['child'], goalSetOn: dayOf(ago(1)), parent1PersonId: s['parent'], ...body })
        .expect(201)
    ).body.id;
    const [draft] = await plans();
    // Only the current plan has a review due date and proceeds.
    expect(draft).toMatchObject({ status: 'draft', reviewDueOn: null, reviewOverdueDays: 0, proceed: null });
  });

  it('guardianship planning needs the approved guardianship plan (GAP1-45)', async () => {
    const refused = await api()
      .post(`/api/v1/casework/cases/${s['case']}/guardianships`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'] })
      .expect(422);
    expect(refused.body.message).toBe(
      'The child needs an approved permanency plan with guardianship as a goal.',
    );
  });

  it('"Court order received and uploaded" is kept with the questions (v3)', async () => {
    await answerPlanQuestions(api, await as('caseworker'), s['case']!, s['plan']!);
    const [p] = await plans();
    const version = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .expect(200)
    ).body[0].version as number;
    await api()
      .put(`/api/v1/casework/permanency/${s['plan']}/questions`)
      .set(await as('caseworker'))
      .set('If-Match', String(version))
      .send({ answers: { ...p!.questions, courtOrderReceived: true } })
      .expect(200);
    expect((await plans())[0]!.questions).toMatchObject({ courtOrderReceived: true, q7: 'no' });
  });

  it('approved: due = removal + 180 days, overdue days, the approver and Proceed into guardianship', async () => {
    await api()
      .post(`/api/v1/casework/permanency/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    // The inbox summary names the goals by their labels, never their code keys (live walks).
    const inbox = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(inbox.body.find((a: { kind: string }) => a.kind === 'casework.permanency-plan').summary).toBe(
      'Guardianship by a relative (concurrent Guardianship by a non-relative)',
    );
    expect((await decide(api, as, 'casework.permanency-plan')).status).toBe(201);
    const [p] = await plans();
    const due = plusDays(dayOf(removedAt), 180);
    const today = dayOf(new Date().toISOString());
    expect(p).toMatchObject({
      status: 'approved',
      reviewDueOn: due,
      reviewStatus: 'overdue',
      reviewOverdueDays: between(due, today),
      proceed: 'guardianship',
      decidedByName: expect.any(String),
    });
    expect(p!.reviewOverdueDays).toBeGreaterThan(15);
    // The work list's review timer is due on the same day.
    const timer = (await caseView(api, as, s['case']!)).timers.find((x: { label: string }) =>
      x.label.startsWith('Permanency plan review'),
    );
    expect(dayOf(timer.dueAt)).toBe(due);
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/guardianships`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'] })
      .expect(201);
  });

  it('blank once the removal ends (GAP4-32)', async () => {
    await exitPlacement(api, as, s['placement']!, {
      exitAt: new Date().toISOString(),
      exitType: 'permanently-leaving',
      exitReason: 'adoption-non-relative',
    });
    const [p] = await plans();
    expect(p).toMatchObject({
      status: 'approved',
      reviewDueOn: null,
      reviewStatus: 'not-applicable',
      reviewOverdueDays: 0,
    });
  });
});
