import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 151 (CJAMS In-Home Services video, service plan): the Add Service Plan fields (name,
 * start and end required; persons benefiting per version), goals from the goal list with a status,
 * action dates within the plan period, the candidacy fields casework.candidacy-required asks for,
 * the candidacy history, deleting a draft version, the Plan of Safe Care on an in-home case and the
 * supervisor capturing signatures on a pending version. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Service plan, CJAMS parity (increment 151)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const caseView = async (who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const status = (expected: number) => (r: request.Response) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const startPlan = async (body: object, expected: number) =>
    api()
      .post(`/api/v1/casework/cases/${s['case']}/plans`)
      .set(await as('caseworker'))
      .send(body)
      .expect(status(expected));
  const addItem = async (body: object, expected = 201) =>
    (
      await api()
        .post(`/api/v1/casework/plans/${s['plan']}/items`)
        .set(await as('caseworker'))
        .send(body)
        .expect(status(expected))
    ).body;
  const candidacy = async (body: object, expected: number) => {
    const plan = (await caseView()).plan;
    const version = plan.candidacies.find((c: { childPersonId: string }) => c.childPersonId === s['child']);
    return api()
      .put(`/api/v1/casework/plans/${plan.id}/candidacy/${s['child']}`)
      .set({ ...(await as('caseworker')), 'If-Match': String(version?.version ?? 0) })
      .send(body)
      .expect(status(expected));
  };
  const signature = { signerType: 'parent', name: 'SYN Signer', signedOn: '2026-10-21', method: 'refused' };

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
    const intake = await as('intakeWorker');
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(intake)
        .send({ channel: 'face-to-face', purpose: 'request-for-services' })
        .expect(201)
    ).body.id as string;
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(intake)
          .send({ givenName, familyName: 'Planfield', birthDate })
          .expect(201)
      ).body.id as string;
    s['child'] = await person('Robin', '2016-03-03');
    s['parent'] = await person('Morgan', '1988-04-04');
    for (const [personId, roles] of [
      [s['child'], ['child']],
      [s['parent'], ['parent']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(intake)
        .send({ personId, roles, personRole: 'in-household' })
        .expect(201);
    const version = async () =>
      (await api().get(`/api/v1/intake/reports/${report}`).set(intake).expect(200)).body.version as number;
    let v = await version();
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set({ ...intake, 'If-Match': String(v) })
      .send({ narrative: 'SYN: the family asks for in-home support after a school exclusion.' })
      .expect(200);
    v = await version();
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set({ ...intake, 'If-Match': String(v) })
      .send({
        answers: {
          rfsTypes: ['in-home-services'],
          inHomeSubtypes: ['consolidated-services'],
          basis: 'voluntary',
          servicesRequested: 'SYN: a parenting programme.',
        },
      })
      .expect(200);
    v = await version();
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set({ ...intake, 'If-Match': String(v) })
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    v = await version();
    const sup = await as('supervisor');
    s['case'] = (
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set({ ...sup, 'If-Match': String(v) })
        .send({ decision: 'screen-in' })
        .expect(201)
    ).body.serviceCaseId;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('Add Service Plan: name, start, end and persons benefiting are required', async () => {
    const base = { startOn: '2026-10-01', endOn: '2027-03-31', beneficiaryPersonIds: [s['parent']] };
    const noName = await startPlan(base, 422);
    expect(noName.body.details[0]).toMatchObject({
      field: 'name',
      message: 'Please enter Service Plan Name (Format: Last Name Family Service Plan)',
    });
    const named = { ...base, name: 'Planfield Family Service Plan' };
    await startPlan({ ...named, startOn: undefined }, 422);
    await startPlan({ ...named, beneficiaryPersonIds: [] }, 422);
    await startPlan({ ...named, endOn: '2026-09-01' }, 422);
    await startPlan({ ...named, beneficiaryPersonIds: [t.users['caseworker']!.id] }, 422);
    s['plan'] = (await startPlan(named, 201)).body.id;
    const view = await caseView();
    expect(view.plan).toMatchObject({
      name: 'Planfield Family Service Plan',
      startOn: '2026-10-01',
      endOn: '2027-03-31',
      beneficiaryPersonIds: [s['parent']],
      supervisorMaySign: false,
    });
    expect(view.plan.createdAt).toBeTruthy();
    expect(view.planVersions[0]).toMatchObject({ beneficiaryPersonIds: [s['parent']], signatures: [] });
    // Demo validation video 3 (C-190): the case SUMMARY knows the request's types and sub-types.
    expect(view.intakeSummary).toMatchObject({
      purpose: 'request-for-services',
      requestTypes: ['in-home-services'],
      requestSubTypes: ['consolidated-services'],
    });
    // The name cannot be cleared on the draft.
    await api()
      .put(`/api/v1/casework/plans/${s['plan']}/header`)
      .set({ ...(await as('caseworker')), 'If-Match': String(view.plan.version) })
      .send({ name: '  ' })
      .expect(status(422));
  });

  it('the Plan of Safe Care is offered on the in-home case', async () => {
    expect((await caseView()).tabs).toContain('safe-care');
    // Increment 174 (CJAMS SEN document): a plan starts only for a flagged newborn, after the PADS.
    const refused = await api()
      .post(`/api/v1/casework/cases/${s['case']}/safe-care-plans`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'] })
      .expect(status(422));
    expect(refused.body.message).toMatch(/substance-exposed newborn/);
  });

  it('a goal comes from the goal list with a status; action dates lie within the plan period', async () => {
    await addItem({ kind: 'goal', text: 'SYN goal typed by hand', status: 'in-progress' }, 422);
    await addItem({ kind: 'goal', code: 'parenting-youth', text: 'Parenting youth needs are met' }, 422);
    await addItem({ kind: 'goal', code: 'not-a-goal', text: 'SYN goal', status: 'in-progress' }, 422);
    const goal = (
      await addItem({
        kind: 'goal',
        code: 'parenting-youth',
        text: 'Parenting youth needs are met',
        status: 'in-progress',
      })
    ).id;
    const objective = (
      await addItem({
        kind: 'objective',
        parentId: goal,
        text: 'SYN: steady routines',
        status: 'in-progress',
      })
    ).id;
    const action = {
      kind: 'action',
      status: 'in-progress',
      parentId: objective,
      text: 'SYN: weekly parenting group',
      beneficiaryPersonIds: [s['parent']],
      responsiblePersonId: s['parent'],
      startOn: '2026-09-15',
      endOn: '2026-12-15',
    };
    const early = await addItem(action, 422);
    expect(early.details[0].code).toBe('OUTSIDE_PLAN_PERIOD');
    await addItem({ ...action, startOn: '2026-10-15', endOn: '2027-05-01' }, 422);
    await addItem({ ...action, startOn: '2026-10-15' });
  });

  it('candidacy: criteria, then EBP utilization when referred, then a reason when not utilized', async () => {
    const base = {
      track: 'traditional',
      candidate: true,
      determinedOn: '2026-10-01',
      criteria: ['prior-child-welfare', 'risk-of-harm'],
      ebpReferral: true,
      familyFirstAttested: false,
    };
    await candidacy({ ...base, criteria: [] }, 422);
    await candidacy(base, 422);
    await candidacy({ ...base, ebpUtilization: 'not-utilized' }, 422);
    await candidacy({ ...base, criteria: ['not-a-criterion'], ebpUtilization: 'utilized' }, 422);
    await candidacy({ ...base, ebpUtilization: 'not-utilized', ebpReason: 'not-available' }, 200);
    // A "No" referral keeps no utilization or reason.
    await candidacy({ ...base, ebpReferral: false, ebpUtilization: 'utilized', ebpReason: 'waitlist' }, 200);
    const view = await caseView();
    expect(view.plan.candidacies[0]).toMatchObject({
      criteria: ['prior-child-welfare', 'risk-of-harm'],
      ebpReferral: false,
      ebpUtilization: null,
      ebpReason: null,
    });
    // The candidacy History: every saved determination with its answers.
    const saved = view.history.filter(
      (h: { action: string }) => h.action === 'casework.plan-candidacy-saved',
    );
    expect(saved).toHaveLength(2);
    expect(saved[0].detail).toMatchObject({
      childPersonId: s['child'],
      ebpUtilization: 'not-utilized',
      ebpReason: 'not-available',
      criteria: ['prior-child-welfare', 'risk-of-harm'],
    });
  });

  it('the supervisor reviewing a pending version captures signatures on it', async () => {
    await api()
      .post(`/api/v1/casework/plans/${s['plan']}/supervisor-signatures`)
      .set(await as('supervisor'))
      .send(signature)
      .expect(status(403));
    await api()
      .post(`/api/v1/casework/plans/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(status(201));
    // The worker's own route is closed to the supervisor, and the supervisor's to the worker.
    await api()
      .post(`/api/v1/casework/plans/${s['plan']}/supervisor-signatures`)
      .set(await as('caseworker'))
      .send(signature)
      .expect(status(403));
    expect((await caseView('supervisor')).plan.supervisorMaySign).toBe(true);
    await api()
      .post(`/api/v1/casework/plans/${s['plan']}/supervisor-signatures`)
      .set(await as('supervisor'))
      .send(signature)
      .expect(status(201));
    const view = await caseView('supervisor');
    expect(view.plan.signatures).toEqual([
      expect.objectContaining({ name: 'SYN Signer', method: 'refused' }),
    ]);
    expect(view.planVersions[0].signatures).toHaveLength(1);
    // A submitted version cannot be deleted.
    await api()
      .post(`/api/v1/casework/plans/${s['plan']}/remove`)
      .set(await as('caseworker'))
      .expect(status(422));
  });

  it('a draft version can be deleted; its number is not reused', async () => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = list.body.find((a: { kind: string; link: string }) => a.kind === 'casework.service-plan');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set({ ...(await as('supervisor')), 'If-Match': String(item.version) })
      .send({ decision: 'approve', note: 'SYN approval' })
      .expect(status(201));
    // After approval the supervisor no longer signs.
    await api()
      .post(`/api/v1/casework/plans/${s['plan']}/supervisor-signatures`)
      .set(await as('supervisor'))
      .send(signature)
      .expect(status(403));
    const next = {
      startOn: '2027-04-01',
      endOn: '2027-09-30',
      beneficiaryPersonIds: [s['parent'], s['child']],
    };
    const v2 = (await startPlan(next, 201)).body;
    expect(v2).toMatchObject({ versionNo: 2, name: 'Planfield Family Service Plan' });
    await api()
      .post(`/api/v1/casework/plans/${v2.id}/remove`)
      .set(await as('supervisor'))
      .expect(status(403));
    await api()
      .post(`/api/v1/casework/plans/${v2.id}/remove`)
      .set(await as('caseworker'))
      .expect(status(201));
    let view = await caseView();
    expect(view.plan).toMatchObject({ versionNo: 1, status: 'approved' });
    expect(view.planVersions.map((v: { versionNo: number }) => v.versionNo)).toEqual([1]);
    expect(view.history.map((h: { action: string }) => h.action)).toContain('casework.plan-version-deleted');
    const v3 = (await startPlan(next, 201)).body;
    expect(v3.versionNo).toBe(3);
    view = await caseView();
    expect(view.plan).toMatchObject({ versionNo: 3, beneficiaryPersonIds: [s['parent'], s['child']] });
    s['v3'] = v3.id;
  });

  // Demo validation video 3 (matrix C-296, D-28; frame f0112: Delete, Import and Close Plan).
  it('Close Plan ends the approved plan today once no version of it is open', async () => {
    const worker = await as('caseworker');
    // Version 3 is an open draft: the plan cannot be closed yet.
    await api().post(`/api/v1/casework/plans/${s['plan']}/close`).set(worker).expect(status(422));
    await api().post(`/api/v1/casework/plans/${s['v3']}/remove`).set(worker).expect(status(201));
    // Only the family worker closes a plan.
    await api()
      .post(`/api/v1/casework/plans/${s['plan']}/close`)
      .set(await as('supervisor'))
      .expect(status(403));
    const closed = await api()
      .post(`/api/v1/casework/plans/${s['plan']}/close`)
      .set(worker)
      .expect(status(201));
    expect(closed.body.endOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const view = await caseView();
    expect(view.servicePlans[0]).toMatchObject({
      status: 'approved',
      closed: true,
      endOn: closed.body.endOn,
    });
    expect(view.plan).toMatchObject({ versionNo: 1, status: 'approved', endOn: closed.body.endOn });
    expect(view.history.map((h: { action: string }) => h.action)).toContain('casework.plan-closed');
    // A closed plan is not closed twice.
    await api().post(`/api/v1/casework/plans/${s['plan']}/close`).set(worker).expect(status(422));
  });
});
