import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 189 (WP3): the dependency petition the next court day after a removal and the 30-day
 * shelter care limit (OOH-55); the CJAMS petition details with other clients and the
 * "Guardianship/TPR" type (ADP-9, GAP-12); the adoption matching review 15 working days after the
 * court changes the plan to adoption (ADP-6); the removal's audit log (OOH-6); the CJAMS Search
 * Provider (OOH-28); the SDM screening read through on the service case (CC-10). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

describe.skipIf(!url)('Increment 189: placement, court and permanency follow-ups', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const post = async (path: string, body: object, status = 201) =>
    api()
      .post(`/api/v1/court/${path}`)
      .set(await as('caseworker'))
      .send(body)
      .expect(status);
  const caseBody = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const timers = async () =>
    ((await caseBody()).timers as { label: string; dueAt: string }[]).map((x) => ({
      ...x,
      label: x.label.split(' · ')[0]!,
    }));
  const labels = async () => (await timers()).map((x) => x.label);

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
    const opened = await openCase(api, as, t.users, 'Petitionfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a court-ordered removal starts the dependency petition timer; filing it satisfies the timer', async () => {
    expect(await labels()).toContain('Dependency petition due');
    // A petition of another type does not answer it.
    const bad = await post(
      `cases/${s['case']}/petitions`,
      {
        childPersonIds: [s['child']],
        otherClientPersonIds: [s['child']],
        type: 'guardianship-tpr',
        filedOn: day(ago(3)),
        court: 'SYN Circuit Court',
      },
      422,
    );
    expect(bad.body.details[0].code).toBe('IS_PETITION_CHILD');
    const gtpr = (
      await post(`cases/${s['case']}/petitions`, {
        childPersonIds: [s['child']],
        otherClientPersonIds: [s['parent']],
        type: 'guardianship-tpr',
        filedOn: day(ago(3)),
        court: 'SYN Circuit Court',
        docketNumber: 'SYN-CP-0189',
        details: {
          childAttorney: 'SYN Child Attorney',
          ldssAttorney: 'SYN Agency Attorney',
          witness: 'SYN Witness',
        },
      })
    ).body;
    expect(gtpr.ids).toHaveLength(1);
    expect(await labels()).toContain('Dependency petition due');
    await post(`cases/${s['case']}/petitions`, {
      childPersonId: s['child'],
      type: 'cina',
      filedOn: day(ago(9)),
      court: 'SYN Juvenile Court',
    }).then((r) => (s['cina'] = r.body.id));
    expect(await labels()).not.toContain('Dependency petition due');
    const court = (
      await api()
        .get(`/api/v1/court/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    const p = court.petitions.find((x: { id: string }) => x.id === gtpr.id);
    expect(p).toMatchObject({
      type: 'guardianship-tpr',
      docketNumber: 'SYN-CP-0189',
      details: {
        childAttorney: 'SYN Child Attorney',
        ldssAttorney: 'SYN Agency Attorney',
        witness: 'SYN Witness',
      },
    });
    expect(p.otherClients.map((o: { id: string }) => o.id)).toEqual([s['parent']]);
    const unknown = await post(
      `cases/${s['case']}/petitions`,
      {
        childPersonId: s['child'],
        otherClientPersonIds: ['00000000-0000-4000-8000-000000000189'],
        type: 'cina',
        filedOn: day(ago(3)),
        court: 'SYN Juvenile Court',
      },
      422,
    );
    expect(unknown.body.details[0].code).toBe('NOT_ON_CASE');
  });

  it('the shelter care hearing starts the 30-day limit; the adjudicatory hearing ends it', async () => {
    const hearing = async (type: string, daysAgo: number) => {
      const id = (await post(`petitions/${s['cina']}/hearings`, { type, scheduledAt: ago(daysAgo) })).body
        .id as string;
      await post(`hearings/${id}/outcome`, { status: 'held', heldAt: ago(daysAgo) });
      return id;
    };
    await hearing('shelter', 8);
    const shelter = (await timers()).find((x) => x.label === 'Shelter care order ends (30 days)');
    expect(shelter).toBeTruthy();
    expect(Math.round((Date.parse(shelter!.dueAt) - Date.parse(ago(8))) / 86_400_000)).toBe(30);
    s['adjudicatory'] = await hearing('adjudicatory', 4);
    expect(await labels()).not.toContain('Shelter care order ends (30 days)');
  });

  it('an order changing the plan to adoption starts the matching review in 15 working days', async () => {
    await post(`hearings/${s['adjudicatory']}/order`, {
      orderedOn: day(ago(4)),
      type: 'permanency',
      permanencyGoal: 'adoption',
    });
    const review = (await timers()).find((x) => x.label === 'Adoption matching review due');
    expect(review).toBeTruthy();
    // 15 working days are at least 21 calendar days (three weekends).
    const days = (Date.parse(review!.dueAt) - Date.parse(`${day(ago(4))}T12:00:00Z`)) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(21);
    expect(days).toBeLessThanOrEqual(25);
  });

  it('the removal audit log lists who changed what', async () => {
    const log = (
      await api()
        .get(`/api/v1/casework/removals/${s['removal']}/audit-log`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as { record: string; action: string; by: string; changes: { field: string; to: string }[] }[];
    expect(log.some((e) => e.record === 'Removal' && e.action === 'insert')).toBe(true);
    const status = log.find((e) => e.changes.some((c) => c.field === 'Status' && c.to === 'in-care'));
    expect(status?.by).toBeTruthy();
    expect(JSON.stringify(log)).not.toContain('agency_id');
  });

  it('Search Provider filters by the CJAMS criteria and ranks the result', async () => {
    const seed = async (ext: string, name: string, attrs: object) =>
      tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, county, search_attributes, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'foster-home', 'licensed', 2, 'Demo County', $4, $5, $5)`,
        [t.agencyId, ext, name, JSON.stringify(attrs), t.users['supervisor']!.id],
      );
    await seed('SYN-PRV-S1', 'SYN Public Home Birch', {
      sector: 'public',
      zip: '55101',
      youngestAge: 0,
      oldestAge: 10,
      childCharacteristics: ['sibling-group'],
    });
    await seed('SYN-PRV-S2', 'SYN Private Agency Maple', {
      sector: 'private',
      zip: '55102',
      bundledServices: ['respite'],
    });
    const search = async (q: Record<string, string>) =>
      (
        await api()
          .get(`/api/v1/casework/removals/${s['removal']}/provider-search`)
          .query(q)
          .set(await as('caseworker'))
          .expect(200)
      ).body.map((r: { name: string }) => r.name) as string[];
    expect(await search({ sector: 'public' })).toEqual(['SYN Public Home Birch']);
    expect(await search({ sector: 'private', bundledService: 'respite' })).toEqual([
      'SYN Private Agency Maple',
    ]);
    expect(await search({ zip: '5510', childCharacteristic: 'sibling-group' })).toEqual([
      'SYN Public Home Birch',
    ]);
    expect(await search({ youngestAge: '12' })).not.toContain('SYN Public Home Birch');
    expect(await search({ providerId: 'syn-prv-s2' })).toEqual(['SYN Private Agency Maple']);
    await api()
      .get(`/api/v1/casework/removals/${s['removal']}/provider-search`)
      .query({ sector: 'other' })
      .set(await as('caseworker'))
      .expect(422);
  });

  it('the service case reads the SDM screening of its reports through (Case Connect)', async () => {
    const sdm = (await caseBody()).sdmScreenings as {
      reportNumber: string;
      decision: string | null;
      items: { type: string }[];
    }[];
    expect(sdm).toHaveLength(1);
    expect(sdm[0]!.reportNumber).toBeTruthy();
    expect(sdm[0]!.items.length).toBeGreaterThan(0);
  });
});
