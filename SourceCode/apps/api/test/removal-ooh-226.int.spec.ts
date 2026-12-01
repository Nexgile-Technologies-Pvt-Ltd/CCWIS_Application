import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, caseView, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 226 (gap brief ooh-gap-2026-11-05, OOH-D-8, 9, 10, 14, 23, 25, 33, 43): a completed
 * unsafe safety assessment on the service case meets the removal's unsafe-decision prerequisite; the
 * child cards; the start date checklist blocks Send for approval on all four items but not a draft;
 * the removal types; the rate category and the grid's Name and Address. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Increment 226: removal rules and the removal and placement view', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const view = () => caseView(api, as, s['case']!);
  /** A safety assessment row on the service case, as the assessment lifecycle leaves it. */
  const safety = async (status: string, result: string, decidedAt: string) =>
    tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO casework.case_assessment
         (id, agency_id, case_id, template, child_person_id, child_person_ids, form_response_id, result,
          status, submitted_at, decided_at, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'safe-c', $3, ARRAY[$3]::uuid[], gen_random_uuid(), $4, $5, $6, $7, $8, $8)`,
      [
        t.agencyId,
        s['case'],
        s['child'],
        result,
        status,
        decidedAt,
        status === 'submitted' ? null : decidedAt,
        t.users['supervisor']!.id,
      ],
    );
  const body = () => ({
    childPersonId: s['child'],
    removedAt: ago(5),
    manner: 'court-ordered',
    reasons: ['neglect'],
    legalCustody: 'agency',
    circumstances: 'SYN: removed after the child was found alone at home.',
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
      // The product default: every checklist item blocks (Q-2).
      { productDefaults: true, removalChecklistRequired: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, address, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-226', 'SYN Aspen Family Home', 'foster-home', 'licensed', 2, '3 SYN Court, Synville', $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await openCase(api, as, t.users, 'Oakridgesyn');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('Q-3: the removal types; a retired or unknown type is refused', async () => {
    const values = (
      await api()
        .get('/api/v1/config/code-tables/removal-manner/values')
        .set(await as('caseworker'))
        .expect(200)
    ).body.map((v: { key: string; label: string }) => [v.key, v.label]);
    expect(values).toEqual([
      ['court-ordered', 'Judicial determination'],
      ['voluntary', 'Voluntary placement'],
      ['safe-haven', 'Safe haven'],
    ]);
    for (const manner of ['not-yet-determined', 'emergency'])
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({ ...body(), manner, noUnsafeReason: 'SYN: police removal before the assessment.' })
        .expect(422);
  });

  it('OOH-D-8 / 9: the service case safety assessment, the child card and the prerequisite', async () => {
    let c = await view();
    const card = () => c.removalChildren.find((k: { personId: string }) => k.personId === s['child']);
    expect(card()).toMatchObject({
      safetyRecommendation: null,
      removalDate: null,
      removal: null,
      inCare: false,
    });
    // A safety assessment still waiting for review does not count.
    await safety('submitted', 'unsafe', ago(4));
    c = await view();
    expect(card().safetyRecommendation).toBeNull();
    await safety('approved', 'unsafe', ago(3));
    c = await view();
    expect(card().safetyRecommendation).toMatchObject({
      recommendation: 'unsafe',
      label: 'Unsafe',
      unsafe: true,
      source: 'case',
      decidedOn: ago(3).slice(0, 10),
    });
    // A draft removal with no "no unsafe decision" reason: the case's assessment meets the prerequisite.
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send(body())
        .expect(201)
    ).body.id as string;
    c = await view();
    const check = (key: string) => c.removals[0].checks.find((x: { key: string }) => x.key === key);
    expect(check('unsafe-or-reason')).toMatchObject({
      met: true,
      detail: `Unsafe safety assessment on this case, accepted on ${ago(3).slice(0, 10)}`,
    });
    // A later completed assessment that finds the child safe replaces it.
    await safety('approved', 'safe', ago(2));
    c = await view();
    expect(card().safetyRecommendation).toMatchObject({
      recommendation: 'safe',
      label: 'Safe',
      unsafe: false,
    });
    expect(check('unsafe-or-reason')).toMatchObject({ met: false });
    await safety('approved', 'unsafe', ago(1));
    c = await view();
    expect(check('unsafe-or-reason')).toMatchObject({ met: true });
  });

  it('OOH-D-10 (Q-2): legal custody and citizenship block Send for approval, not the draft', async () => {
    let c = await view();
    const check = (key: string) => c.removals[0].checks.find((x: { key: string }) => x.key === key);
    expect(check('start-legal-custody')).toMatchObject({
      met: false,
      label: 'child has an active legal custody record',
    });
    expect(check('start-legal-custody').advisory).toBeUndefined();
    expect(check('start-citizenship')).toMatchObject({
      met: false,
      label: 'Primary citizenship required',
    });
    expect(check('start-checklist')).toMatchObject({ met: false });
    const submit = async () =>
      api()
        .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
        .set(await as('caseworker'));
    expect((await submit()).status).toBe(422);
    await api()
      .post(`/api/v1/court/cases/${s['case']}/custody`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'agency', fromOn: ago(5).slice(0, 10) })
      .expect(201);
    c = await view();
    expect(check('start-legal-custody')).toMatchObject({ met: true });
    expect((await submit()).status).toBe(422);
    await tenantQuery(t.pool, t.agencyId, `UPDATE person.person SET citizenship = 'usa' WHERE id = $1`, [
      s['child'],
    ]);
    c = await view();
    expect(c.removals[0].checks.every((x: { met: boolean }) => x.met)).toBe(true);
    expect((await submit()).status).toBe(201);
    expect((await decide(api, as, 'casework.removal')).status).toBe(201);
    c = await view();
    const card = c.removalChildren.find((k: { personId: string }) => k.personId === s['child']);
    expect(card).toMatchObject({
      removalDate: c.removals[0].removedAt,
      removal: { id: s['removal'], status: 'in-care' },
      inCare: true,
      placement: null,
    });
    expect(card.child.id).toBe(s['child']);
  });

  it('OOH-D-23 / 25 / 33 / 43: rate category, Name and Address on the grid rows', async () => {
    let c = await view();
    expect(c.placementRateCategories['regular-foster-care']).toEqual({
      category: 'family-foster-care',
      label: 'Family foster care',
      period: 'day',
    });
    expect(c.placementRateCategories['independent-living']).toMatchObject({ period: 'month' });
    expect(c.placementRateCategories['trial-home-visit']).toBeUndefined();
    const providers = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    const provider = providers.find((p: { externalId: string }) => p.externalId === 'SYN-PRV-226');
    const placed = (
      await api()
        .post(`/api/v1/casework/removals/${s['removal']}/placements`)
        .set(await as('caseworker'))
        .send({
          providerId: provider.id,
          startAt: ago(4),
          details: {
            responseAccepted: 'yes',
            structure: 'regular-foster-care',
            relationshipToChild: 'non-relative',
            luggage: { had: 'yes' },
          },
          justification: 'SYN: no relative could take the child.',
        })
        .expect(201)
    ).body;
    c = await view();
    const row = c.removals[0].placements.find((p: { id: string }) => p.id === placed.id);
    expect(row).toMatchObject({
      name: 'SYN Aspen Family Home',
      address: '3 SYN Court, Synville',
      rateCategory: { category: 'family-foster-care', label: 'Family foster care', period: 'day' },
      provider: { address: '3 SYN Court, Synville' },
    });
    const card = c.removalChildren.find((k: { personId: string }) => k.personId === s['child']);
    expect(card.placement).toMatchObject({ id: placed.id, providerName: 'SYN Aspen Family Home' });
    expect(card.placement.statusLabel).toBeTruthy();

    await api()
      .post(`/api/v1/casework/cases/${s['case']}/living-arrangements`)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        type: 'fathers-home',
        startAt: ago(3),
        primaryCaregiverPersonId: s['parent'],
        details: {
          caregiver1: 'SYN Rowan Oakridgesyn',
          address: { line1: '1 SYN Way', city: 'Synville', state: 'MN', county: 'Demo County', zip: '55101' },
          luggage: { had: 'yes', newPurchased: 'no' },
        },
      })
      .expect(201);
    c = await view();
    expect(c.livingArrangements[0]).toMatchObject({
      name: 'SYN Rowan Oakridgesyn',
      address: '1 SYN Way, Synville, MN 55101',
      phone: null,
    });
  });
});
