import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { approvedPlacement } from './oohc-flow.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 26 (decisions Q11-1, Q11-2, Q11-3, Q12-1, Q12-2): the removal shows the shelter care
 * findings from the court order; the 15-of-22-months rule; a continued hearing scheduled again when
 * the agency configures it; the prompt when a court order sets a different permanency goal; and the
 * permanency review as a configured form. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const dateAgo = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() - days * DAY));

describe.skipIf(!url)('Court-driven permanency', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const decide = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };
  const cw = () => as('caseworker');
  const removal = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body.removals[0];
  const plan = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await cw())
        .expect(200)
    ).body[0];
  const hearing = async (type: string, daysAgo: number) =>
    (
      await api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await cw())
        .send({ type, scheduledAt: ago(daysAgo) })
        .expect(201)
    ).body.id as string;
  const held = async (id: string, daysAgo: number) =>
    api()
      .post(`/api/v1/court/hearings/${id}/outcome`)
      .set(await cw())
      .send({ status: 'held', heldAt: ago(daysAgo) })
      .expect(201);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        // The director supervises the service case here; C15's test has them record a hearing change.
        director: [...ROLE_GRANTS['director']!, ['court.record.use', 'use']],
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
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
    await decide('investigation.case-request');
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
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          removedAt: ago(30),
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
      .set(await cw())
      .expect(201);
    await decide('casework.removal');
    // Increment 265: a permanency plan needs an approved placement.
    await approvedPlacement(t, api, as, s['removal']!, ago(29), 'director');
    s['petition'] = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await cw())
        .send({ childPersonId: s['child'], type: 'cina', filedOn: dateAgo(29), court: 'SYN Juvenile Court' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('Q11-1: the removal shows the shelter care findings from the court order', async () => {
    expect((await removal()).courtShelter).toBeNull();
    const shelter = await hearing('shelter', 29);
    await held(shelter, 29);
    await api()
      .post(`/api/v1/court/hearings/${shelter}/order`)
      .set(await cw())
      .send({
        orderedOn: dateAgo(29),
        type: 'shelter-care',
        contraryToWelfare: true,
        reasonableEffortsPrevent: true,
      })
      .expect(201);
    expect((await removal()).courtShelter).toEqual({
      orderedOn: dateAgo(29),
      contraryToWelfare: true,
      reasonableEfforts: true,
    });
  });

  it('Q11-2: the 15-of-22-months rule, met by a TPR petition', async () => {
    let tpr = (await removal()).tprTimeline;
    expect(tpr).toMatchObject({
      reached: false,
      thresholdMonths: 15,
      windowMonths: 22,
      petitionFiled: false,
    });
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE casework.removal_episode SET removed_at = now() - interval '16 months' WHERE id = $1`,
      [s['removal']],
    );
    tpr = (await removal()).tprTimeline;
    expect(tpr.reached).toBe(true);
    expect(tpr.monthsInCare).toBeGreaterThanOrEqual(15);
    await api()
      .post(`/api/v1/court/cases/${s['case']}/petitions`)
      .set(await cw())
      .send({ childPersonId: s['child'], type: 'tpr', filedOn: dateAgo(1), court: 'SYN Juvenile Court' })
      .expect(201);
    expect((await removal()).tprTimeline.petitionFiled).toBe(true);
  });

  it('Q11-3: a continued hearing is scheduled again when the agency configures it', async () => {
    const count = async () =>
      (
        await api()
          .get(`/api/v1/court/cases/${s['case']}`)
          .set(await cw())
          .expect(200)
      ).body.petitions
        .find((p: { id: string }) => p.id === s['petition'])
        .hearings.filter((h: { type: string }) => h.type === 'review').length;
    const continueOne = async () => {
      const id = await hearing('review', 3);
      await api()
        .post(`/api/v1/court/hearings/${id}/outcome`)
        .set(await cw())
        .send({
          status: 'continued',
          continuanceReason: 'SYN: the parent’s attorney was unavailable.',
          continuedTo: new Date(Date.now() + 14 * DAY).toISOString(),
        })
        .expect(201);
    };
    await continueOne();
    expect(await count()).toBe(1);
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'court.continuance',
      payload: {
        key: 'court.continuance',
        version: 2,
        hitPolicy: 'FIRST',
        inputs: ['hearingType'],
        outputs: ['action'],
        rules: [{ id: 'all', when: [{ any: true }], then: { action: 'create' } }],
      },
    });
    await continueOne();
    expect(await count()).toBe(3);
  });

  it('C15: a hearing the supervisor cancels tells the family worker; their own change does not', async () => {
    const changed = async () =>
      (
        await api()
          .get('/api/v1/notifications?state=all')
          .set(await cw())
          .expect(200)
      ).body.items.filter((n: { type: string }) => n.type === 'hearing-changed');
    const cancel = async (who: string) =>
      api()
        .post(`/api/v1/court/hearings/${await hearing('review', 4)}/outcome`)
        .set(await as(who))
        .send({ status: 'cancelled', note: 'SYN: the court cancelled the review.' })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
    // The case's own supervisor (only they or the family worker record court information).
    const supervisorId = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body.supervisor.id as string;
    const supervisor = Object.keys(t.users).find((u) => t.users[u]!.id === supervisorId)!;
    const before = (await changed()).length;
    await cancel('caseworker');
    expect(await changed()).toHaveLength(before);
    await cancel(supervisor);
    const after = await changed();
    expect(after).toHaveLength(before + 1);
    expect(after[0]).toMatchObject({
      priority: 'high',
      recordId: s['case'],
      subject: expect.stringMatching(/^Hearing changed: /),
      body: expect.stringMatching(
        /^The Review hearing on .+ was cancelled\. Open the case for the details\.$/,
      ),
    });
  });

  it('Q12-2 and Q12-1: the review is a configured form; a court order with another goal prompts a new plan', async () => {
    // Q26-2: an exception to filing for TPR needs its reason.
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/permanency`)
      .set(await cw())
      .send({
        childPersonId: s['child'],
        primaryGoal: 'reunification',
        goalSetOn: dateAgo(10),
        tprException: 'services-not-provided',
      })
      .expect(422);
    const id = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          primaryGoal: 'reunification',
          concurrentGoal: 'adoption',
          goalSetOn: dateAgo(10),
          tprException: 'services-not-provided',
          tprExceptionReason: 'SYN: the parenting programme has a waiting list.',
          parent1PersonId: s['parent'],
        })
        .expect(201)
    ).body.id;
    // Increment 235 (B10): the ten plan questions are answered before the plan is sent.
    await answerPlanQuestions(api, await cw(), s['case']!, id);
    await api()
      .post(`/api/v1/casework/permanency/${id}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await decide('casework.permanency-plan');
    expect((await removal()).tprTimeline.exception).toEqual({
      code: 'services-not-provided',
      reason: 'SYN: the parenting programme has a waiting list.',
    });
    await api()
      .post(`/api/v1/casework/permanency/${id}/reviews`)
      .set(await cw())
      .send({ reviewedOn: dateAgo(0), answers: { remainsAppropriate: true } })
      .expect(422);
    await api()
      .post(`/api/v1/casework/permanency/${id}/reviews`)
      .set(await cw())
      .send({
        reviewedOn: dateAgo(0),
        answers: {
          remainsAppropriate: true,
          safetyNeedsMet: true,
          compliance: 'partial',
          progress: 'SYN: parenting classes attended; housing still unstable.',
        },
      })
      .expect(201);
    let p = await plan();
    expect(p.reviews[0]).toMatchObject({
      remainsAppropriate: true,
      progress: 'SYN: parenting classes attended; housing still unstable.',
    });
    expect(p.courtGoal).toBeNull();
    const permanencyHearing = await hearing('permanency', 1);
    await held(permanencyHearing, 1);
    await api()
      .post(`/api/v1/court/hearings/${permanencyHearing}/order`)
      .set(await cw())
      .send({
        orderedOn: dateAgo(1),
        type: 'permanency',
        reasonableEffortsPermanency: true,
        bestInterest: true,
        permanencyGoal: 'adoption',
      })
      .expect(201);
    p = await plan();
    expect(p.courtGoal).toEqual({ goal: 'adoption', orderedOn: dateAgo(1) });
  });
});
