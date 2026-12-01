import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 111 (CJAMS assign modal "Unit"; product owner 2026-10-19: state, region, county,
 * team/unit): the administrator builds the hierarchy and puts users in teams; assignment pickers
 * show each worker's team and county. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('Organisation units', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const ids: Record<string, string> = {};
  const add = async (body: object, expected: number) => {
    const auth = await as('admin');
    return api().post('/api/v1/org-units').set(auth).send(body).expect(expected);
  };
  const homeUnit = async (userId: string, orgUnitId: string) =>
    setHomeUnit(api, await as('admin'), userId, orgUnitId);

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: ADMIN,
        caseworker: ROLE_GRANTS['caseworker']!,
        casesup: ROLE_GRANTS['casesup']!,
        intake: ROLE_GRANTS['intake']!,
      },
      { admin: ['admin'], caseworker: ['caseworker'], supervisor: ['casesup'], intakeWorker: ['intake'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('builds state, region, county and team; the levels must go down', async () => {
    await add({ name: 'SYN State', level: 'state', parentId: null }, 201).then(
      (r) => (ids['state'] = r.body.id),
    );
    await add({ name: 'SYN Orphan Region', level: 'region', parentId: null }, 422);
    const region = await add({ name: 'SYN Central Region', level: 'region', parentId: ids['state'] }, 201);
    ids['region'] = region.body.id;
    ids['county'] = (
      await add({ name: 'SYN County', level: 'county', parentId: ids['region'] }, 201)
    ).body.id;
    await add({ name: 'SYN Upside Down', level: 'region', parentId: ids['county'] }, 422);
    await add({ name: 'SYN County', level: 'county', parentId: ids['region'] }, 422);
    ids['team'] = (
      await add({ name: 'SYN CPS Team 1', level: 'unit', parentId: ids['county'] }, 201)
    ).body.id;
    ids['spare'] = (
      await add({ name: 'SYN Spare Team', level: 'unit', parentId: ids['county'] }, 201)
    ).body.id;

    const caseworker = await as('caseworker');
    await api()
      .post('/api/v1/org-units')
      .set(caseworker)
      .send({ name: 'SYN Not Allowed', level: 'unit', parentId: ids['county'] })
      .expect(403);
    const units = (await api().get('/api/v1/org-units').set(caseworker).expect(200)).body;
    expect(units.map((u: { name: string }) => u.name)).toEqual(
      expect.arrayContaining(['SYN State', 'SYN Central Region', 'SYN County', 'SYN CPS Team 1']),
    );
  });

  it('puts users in a team; pickers show the team and county', async () => {
    const admin = await as('admin');
    for (const u of ['caseworker', 'supervisor']) await homeUnit(t.users[u]!.id, ids['team']!);
    const staff = (await api().get('/api/v1/users/staff').set(admin).expect(200)).body;
    expect(staff.find((u: { id: string }) => u.id === t.users['caseworker']!.id)).toMatchObject({
      homeUnitId: ids['team'],
    });
    const assignees = (
      await api()
        .get('/api/v1/investigation/cases/assignees')
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(assignees.find((u: { id: string }) => u.id === t.users['caseworker']!.id)).toMatchObject({
      unit: 'SYN CPS Team 1',
      county: 'SYN County',
    });
  });

  it('renames a unit; a unit with users or units below it cannot be removed', async () => {
    const admin = await as('admin');
    const team = (await api().get('/api/v1/org-units').set(admin).expect(200)).body.find(
      (u: { id: string }) => u.id === ids['team'],
    );
    await api()
      .put(`/api/v1/org-units/${ids['team']}`)
      .set({ ...admin, 'If-Match': String(team.version) })
      .send({ name: 'SYN CPS Team A' })
      .expect(200);
    await api().delete(`/api/v1/org-units/${ids['team']}`).set(admin).expect(422);
    await api().delete(`/api/v1/org-units/${ids['county']}`).set(admin).expect(422);
    await api().delete(`/api/v1/org-units/${ids['spare']}`).set(admin).expect(200);
    const names = (await api().get('/api/v1/org-units').set(admin).expect(200)).body.map(
      (u: { name: string }) => u.name,
    );
    expect(names).toContain('SYN CPS Team A');
    expect(names).not.toContain('SYN Spare Team');
  });

  it('increment 132: rename and home unit accept If-Match; a stale version is a 409', async () => {
    const admin = await as('admin');
    const unit = (await api().get('/api/v1/org-units').set(admin).expect(200)).body.find(
      (u: { id: string }) => u.id === ids['team'],
    );
    expect(unit.version).toBeGreaterThan(0); // renamed once above
    const path = `/api/v1/org-units/${ids['team']}`;
    const stale = await api()
      .put(path)
      .set({ ...admin, 'If-Match': String(unit.version - 1) })
      .send({ name: 'SYN CPS Team Stale' })
      .expect(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    await api()
      .put(path)
      .set({ ...admin, 'If-Match': String(unit.version) })
      .send({ name: 'SYN CPS Team B' })
      .expect(200);
    await api()
      .put(path)
      .set({ ...admin, 'If-Match': String(unit.version) })
      .send({ name: 'SYN CPS Team C' })
      .expect(409);

    const userId = t.users['caseworker']!.id;
    const me = (await api().get('/api/v1/users/staff').set(admin).expect(200)).body.find(
      (u: { id: string }) => u.id === userId,
    );
    const home = `/api/v1/users/${userId}/home-unit`;
    await api()
      .put(home)
      .set({ ...admin, 'If-Match': String(me.version + 1) })
      .send({ orgUnitId: ids['team'] })
      .expect(409);
    await api()
      .put(home)
      .set({ ...admin, 'If-Match': String(me.version) })
      .send({ orgUnitId: ids['team'] })
      .expect(200);
  });

  // Increment 133 (F1): the agency's own levels (Missouri-style circuit), the area level in user
  // paths, and the team a new report belongs to.
  it('increment 133: the agency defines its levels; units follow them; records take the team', async () => {
    const admin = await as('admin');
    const levels = (await api().get('/api/v1/org-levels').set(admin).expect(200)).body;
    expect(levels.map((l: { key: string }) => l.key)).toEqual([
      'state',
      'region',
      'county',
      'office',
      'unit',
    ]);
    expect(levels.find((l: { isAnchor: boolean }) => l.isAnchor).key).toBe('county');

    const level = (key: string, label: string, extra: object = {}) => ({ key, label, ...extra });
    const put = (body: object, expected: number) =>
      api().put('/api/v1/org-levels').set(admin).send(body).expect(expected);
    // County is used by units: it cannot go. One area level, at least one case level.
    await put(
      { levels: [level('state', 'State'), level('unit', 'Team', { isAnchor: true, ownsCases: true })] },
      422,
    );
    await put(
      {
        levels: [
          level('state', 'State', { isAnchor: true }),
          level('county', 'County', { isAnchor: true }),
          level('unit', 'Team', { ownsCases: true }),
        ],
      },
      422,
    );
    await api()
      .put('/api/v1/org-levels')
      .set(await as('caseworker'))
      .send({ levels: [] })
      .expect(403);
    const saved = (
      await put(
        {
          levels: [
            level('state', 'State'),
            level('region', 'Region'),
            level('circuit', 'Judicial circuit', { isAnchor: true }),
            level('county', 'County'),
            level('unit', 'Team', { ownsCases: true }),
          ],
        },
        200,
      )
    ).body;
    expect(saved.map((l: { key: string; rank: number }) => `${l.rank}:${l.key}`)).toEqual([
      '1:state',
      '2:region',
      '3:circuit',
      '4:county',
      '5:unit',
    ]);
    // Units follow the new levels: a circuit sits between the region and the county.
    const circuit = (await add({ name: 'SYN 1st Circuit', level: 'circuit', parentId: ids['region'] }, 201))
      .body.id;
    const county = (await add({ name: 'SYN Circuit County', level: 'county', parentId: circuit }, 201)).body
      .id;
    await add({ name: 'SYN Upside Circuit', level: 'circuit', parentId: county }, 422);
    await add({ name: 'SYN Office', level: 'office', parentId: county }, 422); // office was removed
    const team = (await add({ name: 'SYN Circuit Team', level: 'unit', parentId: county }, 201)).body.id;

    // The worker's area is now the circuit.
    await homeUnit(t.users['caseworker']!.id, team);
    const assignees = (
      await api()
        .get('/api/v1/investigation/cases/assignees')
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(assignees.find((u: { id: string }) => u.id === t.users['caseworker']!.id)).toMatchObject({
      unit: 'SYN Circuit Team',
      county: 'SYN 1st Circuit',
    });

    // A new report belongs to the intake worker's team.
    await homeUnit(t.users['intakeWorker']!.id, team);
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'other' })
        .expect(201)
    ).body.id as string;
    const rows = await tenantQuery<{ org_unit_id: string }>(
      t.pool,
      t.agencyId,
      'SELECT org_unit_id FROM intake.report WHERE id = $1',
      [report],
    );
    expect(rows[0]?.org_unit_id).toBe(team);
  });
});
