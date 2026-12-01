import { QA_REVIEW_SETTINGS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFrom } from '../src/modules/reporting/internal/qa-instrument.js';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { CFSR_ANSWERS, expectStatus, type QaCall, qaCaller, reviewVersion } from './qa-support.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 163: QA review instruments (45 CFR 1355.31–1355.37 structure; 1355.52(d) data quality
 * reviews). A cycle samples by program area within a period under review, with a seed taken from the
 * cycle id; each review uses the CFSR-structured product instrument, with items 4–11 not applicable
 * to a case with no child in care; the lead assigns, the reviewer saves drafts (If-Match) and submits;
 * an area needing improvement needs its rationale; item ratings roll up to outcome ratings; a QA
 * supervisor other than the reviewer approves or returns; results count ratings; the case's worker
 * and supervisor see the approved review unless the agency turns that off. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('QA review instruments', () => {
  let t: T;
  let call: QaCall;
  const s: Record<string, string> = {};
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const id = (u: string) => t.users[u]!.id;
  const act = async (
    user: string,
    path: string,
    body: object,
    expected: number,
    version?: number | string,
  ) => {
    const r = await call('post', `reviews/${s['review']}${path}`, user, {
      body,
      version: version ?? (await reviewVersion(call, s['review']!, 'lead')),
    });
    expectStatus(r, expected);
    return r.body;
  };
  const review = async (user = 'lead') => {
    const r = await call('get', `reviews/${s['review']}`, user);
    expectStatus(r, 200);
    return r.body;
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        qa: ROLE_GRANTS['qa']!,
        director: ROLE_GRANTS['director']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        admin: ADMIN_GRANTS,
      },
      {
        lead: ['qa'],
        reviewer: ['qa'],
        reviewerTwo: ['qa'],
        director: ['director'],
        worker: ['caseworker'],
        otherWorker: ['caseworker'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    call = qaCaller(
      () => t.app.getHttpServer(),
      async (u) => t.token(t.users[u]!),
    );
    // Two open in-home cases worked by `worker` and supervised by `director`, and an adoption case.
    for (const [number, program] of [
      ['SVC-26-16301', 'in-home-services'],
      ['SVC-26-16302', 'in-home-services'],
      ['SVC-26-16303', 'adoption'],
    ] as const)
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO casework.service_case (id, agency_id, case_number, status, case_type, workflow_key, workflow_version,
           program_area, family_worker_id, supervisor_id, opened_at, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, 'open', 'in-home', 'rfs.service-case', 1, $3, $4, $5, now(), $5, $5)`,
        [t.agencyId, number, program, id('worker'), id('director')],
      );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('samples by program area within the period, seeded from the cycle id, on the CFSR instrument', async () => {
    const create = async (body: object, expected = 201) => {
      const r = await call('post', 'cycles', 'lead', { body });
      expectStatus(r, expected);
      return r.body;
    };
    const criteria = { caseTypes: [], status: 'open', programAreas: ['in-home-services'] };
    await create(
      { name: 'SYN backwards', sampleSize: 5, periodFrom: '2026-06-01', periodTo: '2026-01-01', criteria },
      422,
    );
    const past = await create({
      name: 'SYN old period',
      sampleSize: 5,
      periodFrom: '2019-01-01',
      periodTo: '2019-12-31',
      criteria,
    });
    const none = await call('post', `cycles/${past.id}/sample`, 'lead', { body: {} });
    expect(none.body.poolSize).toBe(0);
    const cycle = await create({
      name: 'SYN instrument review',
      sampleSize: 5,
      periodFrom: '2026-01-01',
      periodTo: '2099-12-31',
      criteria,
    });
    expect(cycle).toMatchObject({ instrumentKey: 'reporting.qa-instrument-cfsr', instrumentVersion: 1 });
    const sampled = (await call('post', `cycles/${cycle.id}/sample`, 'lead', { body: {} })).body;
    expect(sampled).toMatchObject({ poolSize: 2, seed: seedFrom(cycle.id) });
    const detail = (await call('get', `cycles/${cycle.id}`, 'director')).body;
    expect(detail.reviews.map((r: { caseNumber: string }) => r.caseNumber).sort()).toEqual([
      'SVC-26-16301',
      'SVC-26-16302',
    ]);
    s['cycle'] = cycle.id;
    s['review'] = detail.reviews[0].id;
    s['case'] = detail.reviews[0].caseId;
    s['other'] = detail.reviews[1].id;
    const view = await review();
    expect(view.items.find((i: { key: string }) => i.key === 'item-4')).toMatchObject({ applicable: false });
    const fields = view.instrument.form.sections.flatMap(
      (x: { fields: { key: string; type: string }[] }) => x.fields,
    );
    expect(fields.find((f: { key: string }) => f.key === 'item-4').type).toBe('guidance');
    expect(view.items).toHaveLength(18);
  });

  it('the lead assigns a reviewer; the reviewer saves drafts with If-Match', async () => {
    await act('director', '/assign', { reviewerId: id('reviewer') }, 403);
    await act('lead', '/assign', { reviewerId: id('worker') }, 422);
    expectStatus(
      await call('post', `reviews/${s['review']}/assign`, 'lead', { body: { reviewerId: id('reviewer') } }),
      422,
    );
    await act('lead', '/assign', { reviewerId: id('reviewer') }, 409, 99);
    await act('lead', '/assign', { reviewerId: id('reviewer') }, 201);
    const draft = { answers: { 'item-1': 'strength' } };
    const put = async (user: string, body: object, expected: number, version?: number) => {
      const r = await call('put', `reviews/${s['review']}`, user, {
        body,
        ...(version === undefined ? {} : { version }),
      });
      expectStatus(r, expected);
    };
    const version = await reviewVersion(call, s['review']!, 'reviewer');
    await put('reviewer', draft, 422);
    await put('reviewerTwo', draft, 403, version);
    await put('director', draft, 403, version);
    await put('reviewer', { answers: { 'item-1': 'excellent' } }, 422, version);
    await put('reviewer', draft, 200, version);
    await put('reviewer', draft, 409, version);
    expect((await review('reviewer')).answers).toEqual({ 'item-1': 'strength' });
    const mine = (await call('get', 'reviews/mine', 'reviewer')).body;
    expect(mine.map((r: { id: string }) => r.id)).toEqual([s['review']]);
  });

  it('submits: an area needing improvement needs its rationale; items roll up to outcomes', async () => {
    const { ['item-3-rationale']: _, ...noRationale } = CFSR_ANSWERS;
    const missing = await act('reviewer', '/submit', { answers: noRationale, outcome: 'meets' }, 422);
    expect(missing.details.map((d: { field: string }) => d.field)).toEqual(['item-3-rationale']);
    await act('reviewer', '/submit', { answers: CFSR_ANSWERS, outcome: 'no-such-outcome' }, 422);
    await act('reviewerTwo', '/submit', { answers: CFSR_ANSWERS, outcome: 'meets' }, 403);
    await act('reviewer', '/submit', { answers: CFSR_ANSWERS, outcome: 'partially-meets' }, 201);
    const view = await review();
    expect(view.status).toBe('submitted');
    expect(view.outcomeRatings).toMatchObject({
      'safety-1': { rating: 'substantially-achieved' },
      'safety-2': { rating: 'partially-achieved', strengths: 1, needsImprovement: 1 },
      'permanency-1': { rating: 'not-applicable', applicable: 0 },
      'well-being-1': { rating: 'substantially-achieved' },
      'well-being-2': { rating: 'not-applicable' },
    });
    expect(view.itemRatings['item-4']).toMatchObject({ rating: 'not-applicable', applicable: false });
    expect(view.canDecide).toBe(true);
    // Submitted: no more drafts.
    expectStatus(
      await call('put', `reviews/${s['review']}`, 'reviewer', {
        body: { answers: {} },
        version: await reviewVersion(call, s['review']!, 'reviewer'),
      }),
      422,
    );
  });

  it('a QA supervisor other than the reviewer decides; others cannot, and the inbox hides it from them', async () => {
    const inbox = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('director'))
        .expect(200)
    ).body as { kind: string }[];
    expect(inbox.some((i) => i.kind === 'reporting.qa-review')).toBe(false);
    await act('director', '/decision', { decision: 'approve' }, 403);
    await act('reviewer', '/decision', { decision: 'approve' }, 403);
    await act('lead', '/decision', { decision: 'return' }, 422);
    await act('lead', '/decision', { decision: 'return', note: 'SYN: say which visits were missed.' }, 201);
    expect(await review('reviewer')).toMatchObject({ status: 'returned', canEdit: true });
    await act('reviewer', '/submit', { answers: CFSR_ANSWERS, outcome: 'partially-meets' }, 201);
    await act('lead', '/decision', { decision: 'approve' }, 201);
    expect(await review()).toMatchObject({ status: 'approved', decidedByName: expect.any(String) });
  });

  it('results count ratings per item and per outcome over approved reviews', async () => {
    const results = (await call('get', `cycles/${s['cycle']}/results`, 'director')).body;
    expect(results).toMatchObject({
      reviewCount: 2,
      approvedCount: 1,
      statuses: { approved: 1, pending: 1 },
    });
    const item = (key: string) => results.items.find((i: { key: string }) => i.key === key);
    expect(item('item-3')).toMatchObject({ strength: 0, needsImprovement: 1, notApplicable: 0 });
    expect(item('item-4')).toMatchObject({ notApplicable: 1 });
    expect(results.outcomes.find((o: { key: string }) => o.key === 'safety-2').ratings).toEqual({
      'partially-achieved': 1,
    });
    // The lead cannot close until every review is approved.
    expectStatus(
      await call('post', `cycles/${s['cycle']}/close`, 'lead', { body: { note: 'SYN: too early' } }),
      422,
    );
  });

  it('the case worker and supervisor see the approved review, unless the agency turns that off', async () => {
    const forCase = async (user: string, expected: number) => {
      const r = await call('get', `cases/${s['case']}/reviews`, user);
      expectStatus(r, expected);
      return r.body;
    };
    const shown = await forCase('worker', 200);
    expect(shown.shared).toBe(true);
    expect(shown.reviews).toHaveLength(1);
    expect(shown.reviews[0]).toMatchObject({
      outcome: 'partially-meets',
      findings: { findings: CFSR_ANSWERS['findings'] },
    });
    expect(shown.reviews[0].items.find((i: { key: string }) => i.key === 'item-3')).toMatchObject({
      rating: 'needs-improvement',
      rationale: CFSR_ANSWERS['item-3-rationale'],
    });
    expect((await forCase('director', 200)).reviews).toHaveLength(1);
    await forCase('otherWorker', 403);
    // A worker without QA permissions cannot open the review itself.
    expectStatus(await call('get', `reviews/${s['review']}`, 'worker'), 403);
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: QA_REVIEW_SETTINGS.key,
      payload: {
        ...QA_REVIEW_SETTINGS,
        rules: QA_REVIEW_SETTINGS.rules.map((r) =>
          r.id === 'share-with-case-team' ? { ...r, then: { value: 'never' } } : r,
        ),
      },
    });
    expect(await forCase('worker', 200)).toEqual({ shared: false, reviews: [] });
  });
});
