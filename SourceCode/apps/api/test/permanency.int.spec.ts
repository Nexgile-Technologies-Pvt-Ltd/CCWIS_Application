import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerPlanQuestions } from './permanency-b10.js';
import { approvedPlacement } from './oohc-flow.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 12 (model2.json `permanency-plan`, FD 07 §1, FD 15): a permanency plan for a child in
 * care, with the order of preference and APPLA age as configuration, supervisor approval, the
 * 180-day review timer, a new version replacing the approved one, and ending the plan.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
/** Today in the test agency's time zone (the API compares dates there). */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

describe.skipIf(!url)('Permanency plan', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const approve = async (kind: string, decision: 'approve' | 'return' = 'approve') => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'Synthetic review note' })
      .expect(201);
  };
  const plans = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const timers = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body.timers.map((x: { label: string }) => x.label.split(' · ')[0]) as string[];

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
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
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
    await approve('investigation.case-request');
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
    s['body'] = JSON.stringify({
      childPersonId: s['child'],
      goalSetOn: today(),
      parent1PersonId: opened.parent,
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  const plan = (extra: Record<string, unknown>) => ({ ...JSON.parse(s['body']!), ...extra });

  it('a plan needs the child in care, a different concurrent goal and a reason below reunification', async () => {
    // Increment 265 (GAP1-31, ADP1-3): no plan before the child is placed with a provider.
    const early = await api()
      .post(`/api/v1/casework/cases/${s['case']}/permanency`)
      .set(await as('caseworker'))
      .send(plan({ primaryGoal: 'adoption' }))
      .expect(422);
    expect(early.body.message).toBe('Add a placement before a permanency plan.');
    // Bring the child into care; still no plan until the placement is approved.
    const removal = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          removedAt: new Date(Date.now() - 86_400_000).toISOString(),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('casework.removal');
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/permanency`)
      .set(await as('caseworker'))
      .send(plan({ primaryGoal: 'adoption' }))
      .expect(422);
    await approvedPlacement(t, api, as, removal, new Date(Date.now() - 3_600_000).toISOString(), 'director');
    const draft = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .send(plan({ primaryGoal: 'adoption' }))
        .expect(201)
    ).body;
    s['v1'] = draft.id;
    let [p] = await plans();
    expect(p.checks.map((c: { key: string; met: boolean }) => [c.key, c.met])).toEqual([
      ['goals-recorded', false],
      ['justification-when-needed', false],
      ['child-in-care', true],
      // Increment 235 (B10): Parent 1 and the ten plan questions.
      ['parent-recorded', true],
      ['questions-answered', false],
    ]);
    // APPLA needs the child to be 14 (increment 235, OOH-34; was 16); the child here is 7.
    const appla = await api()
      .put(`/api/v1/casework/permanency/${s['v1']}`)
      .set(await as('caseworker'))
      .set('If-Match', String(draft.version))
      .send(
        plan({
          primaryGoal: 'appla',
          concurrentGoal: 'adoption',
          justification: 'SYN: no relative or adoptive home',
        }),
      )
      .expect(200);
    [p] = await plans();
    expect(p.checks[0]).toMatchObject({ met: false, detail: 'This goal needs the child to be at least 14' });
    const put = async (status: number, version: number) =>
      api()
        .put(`/api/v1/casework/permanency/${s['v1']}`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send(plan({ primaryGoal: 'reunification', concurrentGoal: 'adoption' }))
        .expect(status);
    await put(200, appla.body.version);
    // Increment 132 (F4 phase 1): a stale version is refused with 409.
    const v = (await plans())[0].version as number;
    expect((await put(409, v - 1)).body.code).toBe('VERSION_CONFLICT');
    expect((await put(200, v)).body.version).toBe(v + 1);
    await api()
      .post(`/api/v1/casework/permanency/${s['v1']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    await answerPlanQuestions(api, await as('caseworker'), s['case']!, s['v1']!);
    [p] = await plans();
    expect(p.checks.every((c: { met: boolean }) => c.met)).toBe(true);
  });

  it('the supervisor approves; the 180-day review starts', async () => {
    await api()
      .post(`/api/v1/casework/permanency/${s['v1']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('casework.permanency-plan');
    const [p] = await plans();
    expect(p).toMatchObject({ status: 'approved', primaryGoal: 'reunification', concurrentGoal: 'adoption' });
    expect(await timers()).toContain('Permanency plan review');
  });

  it('a review that keeps the plan restarts the timer; a new version replaces the approved one', async () => {
    await api()
      .post(`/api/v1/casework/permanency/${s['v1']}/reviews`)
      .set(await as('caseworker'))
      .send({ reviewedOn: today(), remainsAppropriate: true, progress: 'SYN: weekly visits going well.' })
      .expect(201);
    // Increment 235 (B10): the review goes to the supervisor, who approves it.
    await approve('casework.permanency-review');
    let [p] = await plans();
    expect(p.reviews).toHaveLength(1);
    expect(p.reviews[0]).toMatchObject({ status: 'approved', remainsAppropriate: true });
    expect((await timers()).filter((x) => x === 'Permanency plan review')).toHaveLength(1);
    const v2 = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .send(
          plan({
            primaryGoal: 'relative',
            concurrentGoal: 'reunification',
            justification: 'SYN: parents not engaging; aunt is willing to care long term.',
          }),
        )
        .expect(201)
    ).body.id as string;
    await answerPlanQuestions(api, await as('caseworker'), s['case']!, v2);
    await api()
      .post(`/api/v1/casework/permanency/${v2}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('casework.permanency-plan');
    const all = await plans();
    expect(all.map((x: { versionNo: number; status: string }) => [x.versionNo, x.status])).toEqual([
      [2, 'approved'],
      [1, 'superseded'],
    ]);
    await api()
      .post(`/api/v1/casework/permanency/${v2}/transitions/end`)
      .set(await as('caseworker'))
      .send({ endedOn: today(), endReason: 'achieved' })
      .expect(201);
    [p] = await plans();
    expect(p).toMatchObject({ status: 'ended', endReason: 'achieved' });
    expect(await timers()).not.toContain('Permanency plan review');
  });
});
