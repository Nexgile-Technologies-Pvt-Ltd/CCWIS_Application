import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cjamsAgreementAndClosureChecks,
  cjamsCandidacyRefusals,
  cjamsPlanSignaturesAndVisits,
  planPartVersion,
} from './rfs-cjams-steps.js';
import { ifMatchClosure, ifMatchServiceCase } from './if-match-steps.js';
import { cjamsAgreementGrid, cjamsClosureDecision } from './rfs-closure-decision-steps.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 7 exit criterion (model2.json `rfs`): a request for services is approved and opens a
 * service case "to be assigned"; the supervisor assigns a family worker; the worker builds a service
 * plan that the supervisor approves; the case closes with approval and can be reopened. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Request for services and the service case end to end', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  // Increment 151 (CJAMS Add Service Plan): a version's name, period and persons benefiting.
  const newPlan = () => ({
    name: 'SYN Family Service Plan',
    startOn: '2026-10-01',
    endOn: '2027-04-30',
    beneficiaryPersonIds: [s['parent']!],
  });

  const reportVersion = async (id: string): Promise<number> =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body.version;
  const caseView = async (who: string) =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const approve = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = list.body.find(
      (a: { kind: string; link: string }) => a.kind === kind && a.link.includes(s['case']!),
    );
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' });
  };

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
        otherWorker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('stage 1: a request for services needs a family member, the narrative and the request details', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'face-to-face', purpose: 'request-for-services' })
        .expect(201)
    ).body.id as string;
    s['report'] = report;
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName: 'Servicefield', birthDate })
          .expect(201)
      ).body.id as string;
    s['child'] = await person('Jamie', '2015-07-07');
    s['parent'] = await person('Casey', '1987-02-02');
    let view = await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .expect(200);
    expect(view.body.submitChecks.map((c: { key: string }) => c.key)).toEqual([
      'has-person',
      'narrative-recorded',
      'history-clearance-recorded',
      'details-recorded',
      'delay-reason-when-late',
    ]);
    for (const [personId, roles] of [
      [s['child'], ['child']],
      [s['parent'], ['parent']],
    ] as const) {
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    }
    view = await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .expect(200);
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.body.version))
      .send({
        narrative: 'SYN: the parent asks for help managing the child at home after a school exclusion.',
      })
      .expect(200);
    const narrated = await reportVersion(report);
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set({ ...(await as('intakeWorker')), 'If-Match': String(narrated) })
      .send({
        answers: {
          rfsTypes: ['in-home-services', 'ascrs'],
          inHomeSubtypes: ['services-to-family-and-children', 'consolidated-services'],
          basis: 'voluntary',
          servicesRequested: 'SYN: family support and a parenting programme.',
        },
      })
      .expect(200);
    const draft = await reportVersion(report);
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set({ ...(await as('intakeWorker')), 'If-Match': String(draft) })
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
  });

  it('stage 2: approval opens a service case "to be assigned" with the supervisor', async () => {
    const pending = await reportVersion(s['report']!);
    const decided = await api()
      .post(`/api/v1/intake/reports/${s['report']}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending))
      .send({ decision: 'screen-in' })
      .expect(201);
    expect(decided.body).toMatchObject({ status: 'screened-in', investigationId: null });
    s['case'] = decided.body.serviceCaseId;
    const queue = await api()
      .get('/api/v1/casework/cases?scope=to-be-assigned')
      .set(await as('supervisor'))
      .expect(200);
    expect(queue.body.map((c: { id: string }) => c.id)).toContain(s['case']);
    const view = await caseView('supervisor');
    expect(view).toMatchObject({
      status: 'to-be-assigned',
      caseLabel: 'In-home services case',
      programArea: 'in-home-services',
      // Increment 123: the first in-home sub-type with a row in intake.sub-program-map.
      subProgramArea: 'consolidated-services',
      worker: null,
    });
    expect(view.caseNumber).toMatch(/^SVC-\d{2}-\d{5}$/);
    expect(view.members.map((m: { roles: string[] }) => m.roles[0]).sort()).toEqual(['child', 'parent']);
    await api()
      .get(`/api/v1/casework/cases/${s['case']}`)
      .set(await as('caseworker'))
      .expect(403);
  });

  it('stage 2: the supervisor assigns the family worker; the in-home services period starts', async () => {
    // Increment 106 (CJAMS assign modal): family workers with their open service cases.
    const sup = await as('supervisor');
    const load = (await api().get('/api/v1/casework/assignees').set(sup)).body;
    expect(load.find((u: { id: string }) => u.id === t.users['caseworker']!.id).caseload).toBe(0);
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('caseworker'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(403);
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    const view = await caseView('caseworker');
    expect(view.status).toBe('open');
    expect(view.serviceStartOn).toBeTruthy();
    expect(view.timers.map((x: { key: string }) => x.key)).toEqual(['cihs-duration']);
    expect(view.closureChecks.find((c: { key: string }) => c.key === 'plan-approved').met).toBe(false);
  });

  it('stage 4: the service plan needs goals, objectives, actions and candidacy, then supervisor approval', async () => {
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/plans`)
      .set(await as('otherWorker'))
      .send(newPlan())
      .expect(403);
    const plan = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/plans`)
        .set(await as('caseworker'))
        .send(newPlan())
        .expect(201)
    ).body;
    expect(plan).toMatchObject({ versionNo: 1, status: 'draft' });
    const add = async (body: object) =>
      (
        await api()
          .post(`/api/v1/casework/plans/${plan.id}/items`)
          .set(await as('caseworker'))
          .send(body)
          .expect(201)
      ).body.id as string;
    await api()
      .post(`/api/v1/casework/plans/${plan.id}/items`)
      .set(await as('caseworker'))
      .send({ kind: 'objective', text: 'SYN objective without a goal', status: 'in-progress' })
      .expect(422);
    const goal = await add({
      kind: 'goal',
      code: 'safely-at-home',
      status: 'in-progress',
      text: 'SYN: home',
    });
    const objective = await add({
      kind: 'objective',
      parentId: goal,
      text: 'SYN: calmer evenings at home',
      status: 'in-progress',
    });
    // Increment 123 (casework.plan-item-required): an action names who benefits, who is responsible and its dates.
    await api()
      .post(`/api/v1/casework/plans/${plan.id}/items`)
      .set(await as('caseworker'))
      .send({
        kind: 'action',
        status: 'in-progress',
        parentId: objective,
        text: 'SYN: attend a group',
        beneficiaryPersonIds: [s['parent']],
      })
      .expect(422);
    const action = await add({
      kind: 'action',
      status: 'in-progress',
      parentId: objective,
      text: 'SYN: attend a weekly parenting group',
      responsible: 'Parent',
      beneficiaryPersonIds: [s['parent']],
      responsiblePersonId: s['parent'],
      startOn: '2026-10-20',
      endOn: '2027-01-20',
    });
    // Increment 92 (CJAMS): plan name and period, item statuses and per-child candidacy.
    const put = async (path: string, body: object, expected: number) => {
      const version = String(planPartVersion((await caseView('caseworker')).plan, path));
      return api()
        .put(`/api/v1/casework/plans/${plan.id}/${path}`)
        .set({ ...(await as('caseworker')), 'If-Match': version })
        .send(body)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected));
    };
    await put('header', { name: 'SYN Family Service Plan', startOn: '2026-10-20', endOn: '2026-10-01' }, 422);
    await put('header', { name: 'SYN Family Service Plan', startOn: '2026-10-20', endOn: '2027-04-20' }, 200);
    await put(`items/${objective}`, { relatedNeeds: ['parenting'], relatedStrengths: ['motivated'] }, 200);
    await put(`items/${goal}`, { code: 'safely-at-home' }, 200);
    await put(`items/${action}`, { status: 'not-a-status' }, 422);
    await api()
      .post(`/api/v1/casework/plans/${plan.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    await cjamsCandidacyRefusals(put, s);
    // Increment 95: the worker chooses the supervisor; a worker cannot be chosen.
    await api()
      .post(`/api/v1/casework/plans/${plan.id}/transitions/submit`)
      .set(await as('caseworker'))
      .send({ supervisorId: t.users['otherWorker']!.id })
      .expect(422);
    await api()
      .post(`/api/v1/casework/plans/${plan.id}/transitions/submit`)
      .set(await as('caseworker'))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    const queued = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(queued.body.find((r: { kind: string }) => r.kind === 'casework.service-plan')).toMatchObject({
      assignedTo: t.users['supervisor']!.id,
      assignedToMe: true,
    });
    expect((await approve('casework.service-plan')).status).toBe(201);
    await cjamsPlanSignaturesAndVisits(
      { t, s, caseUrl: `/api/v1/casework/cases/${s['case']}`, api, as, approve, caseView },
      plan.id,
    );
    const view = await caseView('caseworker');
    expect(view.plan).toMatchObject({ versionNo: 1, status: 'approved', name: 'SYN Family Service Plan' });
    expect(view.plan.approvedOn).toBeTruthy();
    expect(view.plan.candidacies).toEqual([
      expect.objectContaining({ track: 'prevention', ebpReason: 'waitlist' }),
    ]);
    expect(view.plan.items).toHaveLength(3);
    // On an approved version only progress is recorded: status and comments.
    const actionItem = view.plan.items.find((i: { kind: string }) => i.kind === 'action');
    await put(`items/${actionItem.id}`, { text: 'SYN: changed after approval' }, 422);
    await put(`items/${actionItem.id}`, { status: 'achieved', comments: 'SYN: completed the group' }, 200);
    expect(
      (await caseView('caseworker')).plan.items.find((i: { id: string }) => i.id === actionItem.id),
    ).toMatchObject({
      status: 'achieved',
      responsiblePersonId: s['parent'],
    });
  }, 120_000); // The longest stage: plan, items, candidacy, signatures, approval.

  it('stage 4: a new version starts from the approved one', async () => {
    const v2 = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/plans`)
        .set(await as('caseworker'))
        .send(newPlan())
        .expect(201)
    ).body;
    expect(v2.versionNo).toBe(2);
    const view = await caseView('caseworker');
    expect(view.plan).toMatchObject({ versionNo: 2, status: 'draft', candidacy: null });
    expect(view.plan.items).toHaveLength(3);
    // Increment 123: the per-child candidacy is carried to the new version; the versions list.
    expect(view.plan.candidacies).toEqual([expect.objectContaining({ childPersonId: s['child'] })]);
    expect(view.plan.checks.map((c: { key: string }) => c.key)).toEqual([
      'has-goal-objective-action',
      'children-candidacy-recorded',
    ]);
    expect(view.planVersions[1]).toMatchObject({
      versionNo: 1,
      status: 'approved',
      decidedBy: expect.any(String),
    });
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/plans`)
      .set(await as('caseworker'))
      .send(newPlan())
      .expect(422);
  });

  it('increment 132/142: a missing or stale If-Match refuses an edit of the plan, county or visitation plan', async () => {
    const caseUrl = `/api/v1/casework/cases/${s['case']}`;
    await ifMatchServiceCase({ t, s, caseUrl, api, as, approve, caseView });
  });

  it('stage 7: closure needs the closure record and supervisor approval; the case can be reopened', async () => {
    const caseUrl = `/api/v1/casework/cases/${s['case']}`;
    await api()
      .post(`${caseUrl}/transitions/request-closure`)
      .set(await as('caseworker'))
      .expect(422);
    const { version } = await caseView('caseworker');
    await api()
      .put(`${caseUrl}/closure`)
      .set({ ...(await as('caseworker')), 'If-Match': String(version) })
      .send({
        answers: {
          reason: 'goals-met',
          goalsMet: true,
          summary: 'SYN: evenings are calmer; school place restored.',
        },
      })
      .expect(200);
    await ifMatchClosure({ t, s, caseUrl, api, as, approve, caseView });

    await cjamsAgreementAndClosureChecks({ t, s, caseUrl, api, as, approve, caseView });
    // Increment 156 (CJAMS): the agreements grid and inbox columns, then the DECISION tab closure.
    await cjamsAgreementGrid({ t, s, caseUrl, api, as, approve, caseView });
    await cjamsClosureDecision({ t, s, caseUrl, api, as, approve, caseView });
    let view = await caseView('supervisor');
    expect(view).toMatchObject({ status: 'closed', timers: [], closureDecision: 'close-case' });
    expect(view.closedAt).toBeTruthy();
    expect(view.assignments.filter((a: { endedAt: string | null }) => !a.endedAt)).toEqual([]); // Increment 120
    await api()
      .post(`${caseUrl}/transitions/reopen`)
      .set(await as('supervisor'))
      .send({ reason: 'SYN: new information from the school.' })
      .expect(201);
    view = await caseView('supervisor');
    expect(view).toMatchObject({ status: 'to-be-assigned', worker: null, reopenCount: 1 });
    const actions = view.history.map((h: { action: string }) => h.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'report.screen-in',
        'casework.case-opened',
        'casework.case-assigned',
        'casework.plan-approved',
        'casework.case-closed',
        'casework.case-reopened',
      ]),
    );
  }, 120_000);
});
