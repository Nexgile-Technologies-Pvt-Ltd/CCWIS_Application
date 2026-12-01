import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_COUNTY } from '@ccwis/model';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { CFSR_ANSWERS, completeReview, expectStatus, qaCaller, reviewVersion } from './qa-support.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 52 exit criterion (Minnesota RFP flow mn-wf-qa-case-review, FR6.4, FR6.5): the QA lead
 * sets the criteria (open in-home cases) and a sample of 3; the sample is drawn at random with a
 * recorded seed; reviewers complete the instrument, once per case (increment 163: assigned, submitted
 * and approved); the cycle closes only when all are approved; a second cycle leaves out the cases
 * just reviewed. Synthetic cases.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('QA case review cycles', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const post = async (user: string, path: string, body: object, expected = 201) =>
    api()
      .post(`/api/v1/reporting/qa/${path}`)
      .set(await as(user))
      .send(body)
      .expect((r) => status(r, expected));
  const detail = async (id: string) =>
    (
      await api()
        .get(`/api/v1/reporting/qa/cycles/${id}`)
        .set(await as('reviewer'))
        .expect(200)
    ).body;
  const s: Record<string, string> = {};
  const caseIds = async () =>
    new Map(
      (
        await tenantQuery<{ id: string; case_number: string }>(
          t.pool,
          t.agencyId,
          'SELECT id, case_number FROM casework.service_case',
        )
      ).map((r) => [r.case_number, r.id]),
    );
  const readCase = async (id: string, expected: number) =>
    api()
      .get(`/api/v1/casework/cases/${id}`)
      .set(await as('reviewer'))
      .expect((r) => status(r, expected));
  // Q63-2 (increment 75): the court and finance tabs of a sampled case, by the QA role's permissions.
  const readTabs = async (id: string, expected: number) => {
    for (const path of [
      `court/cases/${id}`,
      `finance/cases/${id}/purchase-authorizations`,
      `finance/cases/${id}/ancillary-payments`,
      `finance/cases/${id}/subsidy-payments`,
    ])
      await api()
        .get(`/api/v1/${path}`)
        .set(await as('reviewer'))
        .expect((r) => status(r, expected));
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        qa: ROLE_GRANTS['qa']!,
        director: ROLE_GRANTS['director']!,
        casesup: ROLE_GRANTS['casesup']!,
        admin: ADMIN_GRANTS,
      },
      {
        lead: ['qa'],
        reviewer: ['qa'],
        director: ['director'],
        sup: ['casesup'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    // Five open in-home cases, one closed in-home case and one open child-protection case.
    const cases: [string, string, string][] = [
      ['SVC-26-00101', 'open', 'in-home'],
      ['SVC-26-00102', 'open', 'in-home'],
      ['SVC-26-00103', 'open', 'in-home'],
      ['SVC-26-00104', 'open', 'in-home'],
      ['SVC-26-00105', 'open', 'in-home'],
      ['SVC-26-00106', 'closed', 'in-home'],
      ['SVC-26-00107', 'open', 'child-protection'],
    ];
    for (const [number, st, type] of cases)
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO casework.service_case (id, agency_id, case_number, status, case_type, workflow_key, workflow_version,
           program_area, supervisor_id, opened_at, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 'rfs.service-case', 1, 'in-home-services', $5, now(), $5, $5)`,
        [t.agencyId, number, st, type, t.users['director']!.id],
      );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('draws a random sample of open in-home cases with a recorded seed', async () => {
    const body = {
      name: 'SYN Q4 in-home review',
      sampleSize: 3,
      criteria: { caseTypes: ['in-home'], status: 'open' },
    };
    await post('director', 'cycles', body, 403);
    await post('lead', 'cycles', { ...body, sampleSize: 500 }, 422);
    s['cycle'] = (await post('lead', 'cycles', body)).body.id;
    const sampled = (await post('lead', `cycles/${s['cycle']}/sample`, {})).body;
    expect(sampled).toMatchObject({ status: 'sampled', poolSize: 5 });
    expect(sampled.seed).toBeGreaterThan(0);
    await post('lead', `cycles/${s['cycle']}/sample`, {}, 422);
    const cycle = await detail(s['cycle']!);
    expect(cycle.reviews).toHaveLength(3);
    for (const r of cycle.reviews) expect(r.caseNumber).toMatch(/^SVC-26-0010[1-5]$/);
    // Q52-2 (increment 63): a QA reviewer reads the sampled cases, and only those.
    const ids = await caseIds();
    const sampledNumbers = new Set(cycle.reviews.map((r: { caseNumber: string }) => r.caseNumber));
    await readCase(cycle.reviews[0].caseId, 200);
    await readTabs(cycle.reviews[0].caseId, 200);
    const other = [...ids].find(([n]) => !sampledNumbers.has(n))!;
    await readCase(other[1], 403);
    await readTabs(other[1], 403);
  });

  it('reviews each case once; the cycle closes only when all are approved', async () => {
    const [first, ...rest] = (await detail(s['cycle']!)).reviews;
    const call = qaCaller(
      () => t.app.getHttpServer(),
      async (u) => t.token(t.users[u]!),
    );
    const users = {
      lead: 'lead',
      reviewer: 'reviewer',
      reviewerId: t.users['reviewer']!.id,
      approver: 'lead',
    };
    await completeReview(call, first.id, users, 'partially-meets');
    // Increment 163: an approved review is not submitted again.
    const version = await reviewVersion(call, first.id, 'reviewer');
    const again = { answers: CFSR_ANSWERS, outcome: 'meets' };
    expectStatus(await call('post', `reviews/${first.id}/submit`, 'reviewer', { body: again, version }), 422);
    await post('lead', `cycles/${s['cycle']}/close`, { note: 'SYN: cycle done' }, 422);
    for (const r of rest) await completeReview(call, r.id, users);
    await post('lead', `cycles/${s['cycle']}/close`, { note: 'SYN: findings shared with supervisors.' });
    // Closing the cycle ends the reviewers' access.
    await readCase(first.caseId, 403);
    await readTabs(first.caseId, 403);
    const log = (
      await api()
        .get(`/api/v1/reporting/qa/cycles/${s['cycle']}/log`)
        .set(await as('director'))
        .expect(200)
    ).body;
    expect(log.cycle).toMatchObject({
      status: 'closed',
      poolSize: 5,
      sampleSize: 3,
      seed: expect.any(Number),
    });
    expect(log.reviews).toHaveLength(3);
    expect(
      log.reviews.find((r: { outcome: string }) => r.outcome === 'partially-meets').answers,
    ).toMatchObject({
      'item-3': 'needs-improvement',
    });
  });

  it('a second cycle leaves out the cases reviewed in the first (FR6.4)', async () => {
    const reviewed = new Set(
      (await detail(s['cycle']!)).reviews.map((r: { caseNumber: string }) => r.caseNumber),
    );
    const id = (
      await post('lead', 'cycles', {
        name: 'SYN follow-up',
        sampleSize: 10,
        criteria: { caseTypes: ['in-home'], status: 'open' },
      })
    ).body.id;
    const sampled = (await post('lead', `cycles/${id}/sample`, {})).body;
    expect(sampled.poolSize).toBe(2);
    const numbers = (await detail(id)).reviews.map((r: { caseNumber: string }) => r.caseNumber);
    expect(numbers).toHaveLength(2);
    for (const n of numbers) expect(reviewed.has(n)).toBe(false);
  });

  it('draws a stratified sample: a fixed number of cases from each case type (Q52-1)', async () => {
    const body = {
      name: 'SYN stratified review',
      sampleSize: 1,
      criteria: { caseTypes: [], status: 'any', strata: { by: 'case-type', perGroup: 1 } },
    };
    await post('lead', 'cycles', { ...body, sampleSize: 2 }, 422);
    const id = (await post('lead', 'cycles', body)).body.id;
    await post('lead', `cycles/${id}/sample`, {});
    // Left after the earlier cycles: the closed in-home case and the child-protection case.
    const numbers = (await detail(id)).reviews.map((r: { caseNumber: string }) => r.caseNumber).sort();
    expect(numbers).toEqual(['SVC-26-00106', 'SVC-26-00107']);
  });

  it('a case county follows the agency setting: the children county, or the one the supervisor records (Q63-1)', async () => {
    const id = [...(await caseIds()).values()][0]!;
    const view = async () =>
      (
        await api()
          .get(`/api/v1/casework/cases/${id}`)
          .set(await as('sup'))
          .expect(200)
      ).body;
    const before = await view();
    expect(before.countySource).toBe('children');
    // The county names the case's version.
    const put = async (user: string, expected: number) => {
      const { version } = await view();
      return api()
        .put(`/api/v1/casework/cases/${id}/county`)
        .set(await as(user))
        .set('If-Match', String(version))
        .send({ county: 'SYN North County' })
        .expect((r) => status(r, expected));
    };
    await put('reviewer', 403);
    await put('sup', 200);
    expect((await view()).county).toBe(before.county);
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: CASE_COUNTY.key,
      payload: {
        ...CASE_COUNTY,
        rules: [{ id: 'source', when: [{ eq: 'source' }], then: { value: 'case' } }],
      },
    });
    expect(await view()).toMatchObject({ countySource: 'case', county: 'SYN North County' });
  });
});
