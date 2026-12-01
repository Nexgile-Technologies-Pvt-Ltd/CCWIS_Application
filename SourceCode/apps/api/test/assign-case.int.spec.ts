import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draftNeglectReport } from './removal-flow.js';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 145 (CJAMS Supervisor List on submit, v1 f0055; Assign Case after "Intake Approved
 * Successfully", v1 f0072 and v3 f0060): the submit needs a chosen supervisor; the approving
 * supervisor assigns the new case to several workers, each with a responsibility, or to another
 * supervisor, and (service case) sets Program Area and Sub Area. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Candidate = {
  id: string;
  workerType: string;
  unit: string | null;
  caseLoad: number;
  totalCases: number;
};
type Assignment = {
  userId: string;
  responsibility: string;
  endedAt: string | null;
  endReason: string | null;
};
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('Supervisor list and Assign Case', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const id = (u: string) => t.users[u]!.id;
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const version = async (report: string, who = 'supervisor') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${report}`)
        .set(await as(who))
        .expect(200)
    ).body.version as number;
  // The version is read before the next request starts (supertest runs one request per server start).
  const headers = async (report: string, who: string) => {
    const v = await version(report, who);
    return { ...(await as(who)), 'If-Match': String(v) };
  };
  const submit = async (report: string, body: object, expected: number) => {
    const h = await headers(report, 'intakeWorker');
    return api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(h)
      .send(body)
      .expect((r) => status(r, expected));
  };
  const approve = async (report: string, body: object) => {
    const h = await headers(report, 'supervisor');
    return (
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(h)
        .send(body)
        .expect((r) => status(r, 201))
    ).body;
  };
  const screenedIn = async (familyName: string) => {
    const { report } = await draftNeglectReport(api, as, familyName);
    await submit(report, { supervisorId: id('supervisor') }, 201);
    return (await approve(report, { decision: 'screen-in', pathway: 'ir' })).investigationId as string;
  };
  const cpsCase = async (caseId: string) =>
    (
      await api()
        .get(`/api/v1/investigation/cases/${caseId}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
  const assignTeam = async (path: string, body: object, expected: number) =>
    api()
      .post(`/api/v1/${path}/assign-team`)
      .set(await as('supervisor'))
      .send(body)
      .expect((r) => status(r, expected));

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: ADMIN,
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        admin: ['admin'],
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        otherSupervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    // One county with a team: the approver and one worker belong to it.
    const add = async (body: object) =>
      (
        await api()
          .post('/api/v1/org-units')
          .set(await as('admin'))
          .send(body)
          .expect(201)
      ).body.id as string;
    const state = await add({ name: 'SYN State', level: 'state', parentId: null });
    const region = await add({ name: 'SYN Region', level: 'region', parentId: state });
    const county = await add({ name: 'SYN County', level: 'county', parentId: region });
    const team = await add({ name: 'SYN Family Team', level: 'unit', parentId: county });
    for (const u of ['supervisor', 'caseworker']) await setHomeUnit(api, await as('admin'), id(u), team);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the submit needs a chosen supervisor; the supervisor list shows role names and units', async () => {
    const { report } = await draftNeglectReport(api, as, 'Supervisorlist');
    const refused = await submit(report, {}, 422);
    expect(refused.body.details[0]).toMatchObject({ field: 'supervisorId', code: 'REQUIRED' });
    const list = (
      await api()
        .get('/api/v1/users?capability=intake.report.decide')
        .set(await as('intakeWorker'))
        .expect(200)
    ).body as { id: string; roles: string[]; unit: string | null }[];
    expect(list.find((u) => u.id === id('supervisor'))).toMatchObject({
      roles: ['casesup'], // the test tenant names each role by its key
      unit: 'SYN Family Team',
    });
    const settings = (
      await api()
        .get('/api/v1/work/ui-settings')
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    expect(settings.agencyShortName).toMatch(/^[A-Z]{1,8}$/);
    await submit(report, { supervisorId: id('otherSupervisor') }, 201);
    // The approval goes to the chosen supervisor only (increment 118).
    const inbox = async (who: string) =>
      (
        await api()
          .get('/api/v1/work/approvals')
          .set(await as(who))
          .expect(200)
      ).body.filter((a: { link: string }) => a.link.includes(report));
    expect((await inbox('otherSupervisor'))[0]).toMatchObject({ assignedTo: id('otherSupervisor') });
  });

  it('CPS case: options, several workers with responsibilities, the primary rule, once only', async () => {
    const caseId = await screenedIn('Assignteam');
    const options = (
      await api()
        .get(`/api/v1/investigation/cases/${caseId}/assign-options`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(options).toMatchObject({
      caseKind: 'investigation',
      awaitingAssignment: true,
      programArea: 'child-protection',
      subProgramArea: 'cps-ir',
      programEditable: false,
      units: [{ name: 'SYN Family Team' }],
    });
    expect(options.caseNumber).toBeTruthy();
    expect(options.defaultUnitId).toBe(options.units[0].id);
    const worker = (options.workers as Candidate[]).find((w) => w.id === id('caseworker'));
    expect(worker).toMatchObject({ workerType: 'caseworker', unit: 'SYN Family Team', caseLoad: 0 });
    // The approver keeps the case with ASSIGN LATER, so is not offered; the other supervisor is.
    expect((options.supervisors as Candidate[]).map((s) => s.id)).toEqual([id('otherSupervisor')]);
    expect((options.workers as Candidate[]).map((w) => w.id)).not.toContain(id('intakeWorker'));

    const path = `investigation/cases/${caseId}`;
    await assignTeam(path, {}, 422);
    await assignTeam(path, { workers: [{ userId: id('caseworker'), responsibility: 'supervisor' }] }, 422);
    await assignTeam(path, { workers: [{ userId: id('intakeWorker'), responsibility: 'family' }] }, 422);
    await assignTeam(
      path,
      {
        workers: [
          { userId: id('otherWorker'), responsibility: 'child' },
          { userId: id('caseworker'), responsibility: 'family' },
        ],
      },
      201,
    );
    const view = await cpsCase(caseId);
    // No primary row: the family worker is the case's worker.
    expect(view.worker.id).toBe(id('caseworker'));
    const open = (view.assignments as Assignment[]).filter((a) => !a.endedAt);
    expect(open.map((a) => [a.userId, a.responsibility]).sort()).toEqual(
      [
        [id('caseworker'), 'family'],
        [id('otherWorker'), 'child'],
        [id('supervisor'), 'supervisor'],
      ].sort(),
    );
    expect(
      (view.assignments as Assignment[]).find(
        (a) => a.userId === id('supervisor') && a.responsibility === 'primary',
      ),
    ).toMatchObject({ endReason: 'reassigned' });
    await assignTeam(path, { workers: [{ userId: id('otherWorker'), responsibility: 'primary' }] }, 422);

    // CASE LOAD and TOTAL CASES count the new assignments (every case type).
    const next = await screenedIn('Quillfeather');
    const loads = (
      await api()
        .get(`/api/v1/investigation/cases/${next}/assign-options`)
        .set(await as('supervisor'))
        .expect(200)
    ).body.workers as Candidate[];
    expect(loads.find((w) => w.id === id('caseworker'))).toMatchObject({ caseLoad: 1, totalCases: 1 });
  });

  it('CPS case: the SUPERVISORS tab hands the case to another supervisor', async () => {
    const caseId = await screenedIn('Assignsupervisor');
    const path = `investigation/cases/${caseId}`;
    await assignTeam(path, { supervisorId: id('caseworker') }, 422);
    await assignTeam(path, { supervisorId: id('otherSupervisor') }, 201);
    const theirs = await cpsCase(caseId);
    expect(theirs.worker.id).toBe(id('otherSupervisor'));
    expect(theirs.supervisor.id).toBe(id('otherSupervisor'));
    const open = (theirs.assignments as Assignment[]).filter((a) => !a.endedAt);
    expect(open.map((a) => [a.userId, a.responsibility]).sort()).toEqual(
      [
        [id('otherSupervisor'), 'primary'],
        [id('otherSupervisor'), 'supervisor'],
      ].sort(),
    );
    // The other supervisor now assigns its worker from the dialog.
    const options = (
      await api()
        .get(`/api/v1/investigation/cases/${caseId}/assign-options`)
        .set(await as('otherSupervisor'))
        .expect(200)
    ).body;
    expect(options.awaitingAssignment).toBe(true);
  });

  it('service case: Program Area and Sub Area chosen at approval, Out of Home listed, workers assigned', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'face-to-face', purpose: 'request-for-services' })
        .expect(201)
    ).body.id as string;
    for (const [givenName, birthDate, roles] of [
      ['Robin', '2016-03-03', ['child']],
      ['Drew', '1986-04-04', ['parent']],
    ] as const) {
      const personId = (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName: 'Assignservice', birthDate })
          .expect(201)
      ).body.id as string;
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personId, roles, personRole: 'in-household' })
        .expect(201);
    }
    const narrated = await headers(report, 'intakeWorker');
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(narrated)
      .send({ narrative: 'SYN: the family asks for in-home support.' })
      .expect(200);
    // Increment 145 defect: a sub-type with no sub area must not be saved as a raw key.
    const detailed = await headers(report, 'intakeWorker');
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set(detailed)
      .send({
        answers: {
          rfsTypes: ['in-home-services'],
          inHomeSubtypes: ['services-to-family-and-children'],
          basis: 'voluntary',
          servicesRequested: 'SYN: parenting support.',
        },
      })
      .expect(200);
    await submit(report, { supervisorId: id('supervisor') }, 201);
    const caseId = (await approve(report, { decision: 'screen-in' })).serviceCaseId as string;
    const options = (
      await api()
        .get(`/api/v1/casework/cases/${caseId}/assign-options`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(options).toMatchObject({
      caseKind: 'service',
      awaitingAssignment: true,
      programArea: 'in-home-services',
      subProgramArea: 'family-preservation',
      programEditable: true,
    });
    expect(options.programAreas).toEqual(
      expect.arrayContaining([
        { key: 'out-of-home', subAreas: ['none'] },
        expect.objectContaining({ key: 'in-home-services' }),
      ]),
    );
    const path = `casework/cases/${caseId}`;
    const workers = [{ userId: id('caseworker'), responsibility: 'family' }];
    await assignTeam(
      path,
      { workers, programArea: 'out-of-home', subProgramArea: 'consolidated-services' },
      422,
    );
    await assignTeam(
      path,
      { workers, programArea: 'in-home-services', subProgramArea: 'continuing-protective-services' },
      201,
    );
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${caseId}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(view).toMatchObject({
      status: 'open',
      worker: { id: id('caseworker') },
      subProgramArea: 'continuing-protective-services',
    });
    const programs = (
      await api()
        .get(`/api/v1/person/program-assignments?recordType=casework.service-case&recordId=${caseId}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body as { subProgramArea: string; endOn: string | null }[];
    // Increment 143 (CJAMS video 3): persons on a new service case start Inactive, so there is no
    // program assignment to update; the case's own program area is set above, and the worker adds
    // each person's assignment ("Identify Active Persons").
    expect(programs).toEqual([]);
  });
});
