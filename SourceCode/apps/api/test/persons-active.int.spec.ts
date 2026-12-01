import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 143 (CJAMS video 1 f0014–f0028, video 3 f0021–f0071): the intake participant's Person
 * Role (In Household / Other) is required and carried to the case; a service case opens with every
 * person Inactive (`casework.persons-start-active`) and the worker activates them with Add Program
 * Assignment (Program Area*, Program Sub Area* filtered by area, Start Date*, End Date). Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Persons: person role, active and inactive (increment 143)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const reportView = async (who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${s['report']}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const assignments = async () =>
    (
      await api()
        .get(`/api/v1/person/program-assignments?recordType=casework.service-case&recordId=${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as { personId: string; subProgramArea: string; endOn: string | null; active: boolean }[];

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
  });

  afterAll(async () => {
    await t?.close();
  });

  it('intake: Person Role is required, validated and can be changed with If-Match', async () => {
    const intake = await as('intakeWorker');
    s['report'] = (
      await api()
        .post('/api/v1/intake/reports')
        .set(intake)
        .send({ channel: 'face-to-face', purpose: 'request-for-services' })
        .expect(201)
    ).body.id;
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(intake)
          .send({ givenName, familyName: 'Rolefield', birthDate })
          .expect(201)
      ).body.id as string;
    s['child'] = await person('Robin', '2016-02-02');
    s['parent'] = await person('Morgan', '1984-01-12');
    const add = (body: object) =>
      api().post(`/api/v1/intake/reports/${s['report']}/participants`).set(intake).send(body);
    await add({ personId: s['child'], roles: ['child'] }).expect(422);
    await add({ personId: s['child'], roles: ['child'], personRole: 'neighbour' }).expect(422);
    await add({ personId: s['child'], roles: ['child'], personRole: 'in-household' }).expect(201);
    await add({ personId: s['parent'], roles: ['parent'], personRole: 'in-household' }).expect(201);

    const view = await reportView();
    const parent = view.participants.find((p: { personId: string }) => p.personId === s['parent']);
    expect(parent.personRole).toBe('in-household');
    const path = `/api/v1/intake/reports/${s['report']}/participants/${parent.id}/person-role`;
    await api().put(path).set(intake).send({ personRole: 'other' }).expect(422);
    await api()
      .put(path)
      .set({ ...intake, 'If-Match': String(view.version) })
      .send({ personRole: 'nobody' })
      .expect(422);
    await api()
      .put(path)
      .set({ ...intake, 'If-Match': String(view.version) })
      .send({ personRole: 'other' })
      .expect(200);
    const after = await reportView();
    expect(after.participants.find((p: { id: string }) => p.id === parent.id).personRole).toBe('other');
    // A stale version is refused.
    await api()
      .put(path)
      .set({ ...intake, 'If-Match': String(view.version) })
      .send({ personRole: 'in-household' })
      .expect(409);
  });

  it('service case: the person role carries over and everyone starts Inactive', async () => {
    const intake = await as('intakeWorker');
    let v = (await reportView()).version;
    await api()
      .patch(`/api/v1/intake/reports/${s['report']}`)
      .set({ ...intake, 'If-Match': String(v) })
      .send({ narrative: 'SYN: the parent asks for in-home support.' })
      .expect(200);
    v = (await reportView()).version;
    await api()
      .put(`/api/v1/intake/reports/${s['report']}/details`)
      .set({ ...intake, 'If-Match': String(v) })
      .send({
        answers: {
          rfsTypes: ['in-home-services'],
          inHomeSubtypes: ['consolidated-services'],
          basis: 'voluntary',
          servicesRequested: 'SYN: family support.',
        },
      })
      .expect(200);
    v = (await reportView()).version;
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/transitions/submit`)
      .set({ ...intake, 'If-Match': String(v) })
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    v = (await reportView('supervisor')).version;
    const decided = await api()
      .post(`/api/v1/intake/reports/${s['report']}/decision`)
      .set({ ...(await as('supervisor')), 'If-Match': String(v) })
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id })
      .expect(201);
    s['case'] = decided.body.serviceCaseId;
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    const roles = Object.fromEntries(
      view.members.map((m: { personId: string; personRole: string }) => [m.personId, m.personRole]),
    );
    expect(roles).toEqual({ [s['child']!]: 'in-household', [s['parent']!]: 'other' });
    // CJAMS video 3 f0064–f0066: no program assignment yet, so "Identify Active Persons" fires.
    expect(await assignments()).toEqual([]);
  });

  it('Add Program Assignment: sub area filtered by area and required; end date optional', async () => {
    const worker = await as('caseworker');
    const settings = (await api().get('/api/v1/person/program-assignments/settings').set(worker).expect(200))
      .body;
    expect(settings.subAreas['in-home-services']).toEqual({
      subAreas: [
        'consolidated-services',
        'continuing-protective-services',
        'family-preservation',
        'intensive-family-services',
        'interagency-family-preservation',
        // Increment 174: the program a SEN service case starts with.
        'services-to-family-and-children',
        'kinship-navigator-services',
      ],
      disabled: ['kinship-navigator-services'],
    });
    expect(settings.collateralRoles).toEqual([]);
    const add = (body: object) =>
      api()
        .post('/api/v1/person/program-assignments')
        .set(worker)
        .send({
          personId: s['child'],
          recordType: 'casework.service-case',
          recordId: s['case'],
          programArea: 'in-home-services',
          startOn: '2026-11-01',
          ...body,
        });
    const code = async (body: object) =>
      (await add(body).expect(422)).body.details?.[0]?.code as string | undefined;
    expect(await code({})).toBe('REQUIRED');
    expect(await code({ subProgramArea: 'cps-ir' })).toBe('NOT_IN_AREA');
    expect(await code({ subProgramArea: 'kinship-navigator-services' })).toBe('INACTIVE');
    expect(await code({ subProgramArea: 'consolidated-services', endOn: '2026-10-01' })).toBe('BEFORE_START');
    await add({ subProgramArea: 'consolidated-services', endOn: '2099-12-31' }).expect(201);
    const rows = await assignments();
    expect(rows).toEqual([
      expect.objectContaining({
        personId: s['child'],
        subProgramArea: 'consolidated-services',
        endOn: '2099-12-31',
        active: true,
      }),
    ]);
    // A planned end date still ahead keeps the assignment open: a second one is refused.
    await add({ subProgramArea: 'family-preservation' }).expect(422);
  });
});
