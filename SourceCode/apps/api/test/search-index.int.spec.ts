import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnitOfWork } from '../src/infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../src/modules/person/person.api.js';
import { SearchIndexing } from '../src/modules/search/internal/search-indexing.js';
import { SEARCH_STORE, type SearchStore } from '../src/modules/search/internal/search-store.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { drainToIndex } from './search-steps.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 164: the search indexer. Records are indexed from the outbox events their writes
 * published (here the test hands each event to the indexer, as the stream consumer does), the
 * query returns only what the user may open, merges and sealing remove entries, and a full
 * reindex rebuilds the index and removes stale entries. Needs PostgreSQL and OpenSearch.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const os = process.env['OPENSEARCH_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
interface Hit {
  type: string;
  id: string;
  title: string;
  summary: string;
  link: string;
}

describe.skipIf(!url || !os)('Search indexer (increment 164)', () => {
  let t: T;
  let store: SearchStore;
  let seq = 0;
  const s: Record<string, string> = {};
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const sql = <R extends Record<string, unknown>>(q: string, p: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, q, p);
  /** Hands every new outbox event to the indexer; returns how many there were. */
  const drain = async () => {
    const before = seq;
    seq = await drainToIndex(t, seq);
    return seq - before;
  };
  const search = async (user: string, q: string, extra: Record<string, string> = {}) => {
    const res = await api()
      .get(`/api/v1/search?${new URLSearchParams({ q, ...extra })}`)
      .set(await as(user))
      .expect(200);
    expect(res.body.available).toBe(true);
    return res.body as { hits: Hit[]; page: number; hasMore: boolean };
  };
  const stale = {
    kind: 'person' as const,
    id: '00000000-0000-7000-8000-00000000abcd',
    title: 'SYN Stalefield',
    summary: '',
    names: ['SYN Stalefield'],
    identifiers: [],
    birthDates: [],
    text: [],
    status: null,
    link: '',
    acl: { orgUnitId: null, assigneeIds: [], restricted: false, sealed: false },
  };
  const ids = async (user: string, q: string, extra: Record<string, string> = {}) =>
    (await search(user, q, extra)).hits.map((h) => h.id);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        sealedReader: [...ROLE_GRANTS['caseworker']!, ['casework.sealed.read', 'use']],
      },
      {
        intakeWorker: ['intake'],
        otherIntake: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        sealedWorker: ['sealedReader'],
      },
      { productDefaults: true, config: { OPENSEARCH_URL: os ?? '' } },
    )) as T;
    store = t.app.get<SearchStore>(SEARCH_STORE);
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Searchfield');
    Object.assign(s, opened);
    const [inv] = await sql<{ report_id: string; case_number: string }>(
      'SELECT report_id, case_number FROM investigation.investigation WHERE id = $1',
      [opened.investigationId],
    );
    s['report'] = inv!.report_id;
    s['caseNumber'] = inv!.case_number;
    const [rep] = await sql<{ report_number: string }>(
      'SELECT report_number FROM intake.report WHERE id = $1',
      [s['report']],
    );
    s['reportNumber'] = rep!.report_number;
    const [child] = await sql<{ person_number: string }>(
      'SELECT person_number FROM person.person WHERE id = $1',
      [opened.child],
    );
    s['childNumber'] = child!.person_number;
  }, 120_000);

  afterAll(async () => {
    if (t && store) await store.drop(t.agencyId);
    await t?.close();
  });

  it('indexes persons, the report and the CPS case from the outbox events', async () => {
    const changed = await sql<{ payload: { recordType: string } }>(
      `SELECT payload FROM audit.outbox_event WHERE event_name = 'audit.Record.Changed.v1'`,
    );
    expect([...new Set(changed.map((c) => c.payload.recordType))]).toEqual(
      expect.arrayContaining(['person', 'intake.report', 'investigation']),
    );
    expect(await drain()).toBeGreaterThan(0);
    const found = await search('caseworker', 'Rowan Searchfield');
    expect(found.hits[0]).toMatchObject({
      type: 'person',
      id: s['child'],
      link: `/app/persons/${s['child']}`,
    });
    expect(found.hits.map((h) => h.id)).toEqual(expect.arrayContaining([s['report'], s['investigationId']]));
    // The reporter's name is never indexed.
    expect(await ids('caseworker', 'SYN Neighbour')).not.toContain(s['report']);
  });

  it('ranks an exact number first, then names (with typing errors), and filters by type', async () => {
    expect((await search('caseworker', s['reportNumber']!)).hits[0]).toMatchObject({
      type: 'report',
      id: s['report'],
    });
    expect((await search('caseworker', s['caseNumber']!.toLowerCase())).hits[0]?.id).toBe(
      s['investigationId'],
    );
    expect((await search('caseworker', s['childNumber']!)).hits[0]?.id).toBe(s['child']);
    expect(await ids('caseworker', 'Rowen Searchfeld')).toContain(s['child']);
    expect(await ids('caseworker', '2019-03-03')).toContain(s['child']);
    expect(await ids('caseworker', 'Searchfield 03/03/2019')).toEqual(
      expect.arrayContaining([s['child'], s['parent']]),
    );
    expect((await ids('caseworker', 'Searchfield 03/03/2019'))[0]).toBe(s['child']);
    const persons = await search('caseworker', 'Searchfield', { type: 'person' });
    expect(new Set(persons.hits.map((h) => h.type))).toEqual(new Set(['person']));
    const page1 = await search('caseworker', 'Searchfield', { type: 'person', pageSize: '1' });
    const page2 = await search('caseworker', 'Searchfield', { type: 'person', pageSize: '1', page: '2' });
    expect(page1.hasMore).toBe(true);
    expect(page2.hits[0]?.id).not.toBe(page1.hits[0]?.id);
  });

  it('returns only what the user may open (two users, different access)', async () => {
    // The CPS case is the assigned caseworker's; another caseworker finds the people, not the case.
    expect(await ids('caseworker', 'Searchfield')).toContain(s['investigationId']);
    const other = await ids('otherWorker', 'Searchfield');
    expect(other).toContain(s['child']);
    expect(other).not.toContain(s['investigationId']);
    expect(await ids('otherWorker', s['caseNumber']!)).not.toContain(s['investigationId']);
    // A restricted report: the worker who took it still finds it, other intake staff do not.
    const view = await api()
      .get(`/api/v1/intake/reports/${s['report']}`)
      .set(await as('supervisor'))
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/restricted`)
      .set(await as('supervisor'))
      .set('If-Match', String(view.body.version))
      .send({ restricted: true, reason: 'SYN: staff member family' })
      .expect(201);
    await drain();
    expect(await ids('intakeWorker', s['reportNumber']!)).toContain(s['report']);
    expect(await ids('otherIntake', s['reportNumber']!)).not.toContain(s['report']);
  });

  it('a merge removes the duplicate and an unmerge brings it back', async () => {
    const dup = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({
          givenName: 'Rowan',
          familyName: 'Searchfield',
          birthDate: '2019-03-03',
          duplicateReason: 'SYN: typed again',
        })
        .expect(201)
    ).body.id as string;
    await drain();
    expect(await ids('caseworker', 'Rowan Searchfield', { type: 'person' })).toEqual(
      expect.arrayContaining([s['child'], dup]),
    );
    const merged = await api()
      .post('/api/v1/persons/merges')
      .set(await as('supervisor'))
      .send({ survivorId: s['child'], mergedId: dup, reason: 'SYN: same child typed twice' })
      .expect(201);
    await drain();
    const after = await ids('caseworker', 'Rowan Searchfield', { type: 'person' });
    expect(after).toContain(s['child']);
    expect(after).not.toContain(dup);
    await api()
      .post(`/api/v1/persons/merges/${merged.body.id}/unmerge`)
      .set(await as('supervisor'))
      .set('If-Match', String(merged.body.version))
      .send({ reason: 'SYN: two different children after all' })
      .expect(201);
    await drain();
    expect(await ids('caseworker', 'Rowan Searchfield', { type: 'person' })).toContain(dup);
  });

  it('a sealed birth identity is found only with the sealed read, and its name leaves the family records', async () => {
    const adoptive = await t.app
      .get(UnitOfWork)
      .run({ agencyId: t.agencyId, userId: t.users['supervisor']!.id, correlationId: 'syn-seal' }, (tx) =>
        t.app.get<PersonDirectory>(PERSON_DIRECTORY).succeed(tx, s['child']!, {
          givenName: 'Robin',
          familyName: 'Adoptfield',
        }),
      );
    await drain();
    expect(await ids('caseworker', 'Rowan Searchfield')).not.toContain(s['child']);
    // The report and the CPS case no longer carry the birth name either.
    expect(await ids('caseworker', 'Rowan Searchfield')).not.toContain(s['investigationId']);
    expect(await ids('sealedWorker', 'Rowan Searchfield', { type: 'person' })).toContain(s['child']);
    expect(await ids('caseworker', 'Robin Adoptfield')).toContain(adoptive);
  });

  it('handles an event twice without change, and a full reindex rebuilds and removes stale entries', async () => {
    const before = await ids('caseworker', 'Searchfield');
    const indexing = t.app.get(SearchIndexing);
    await indexing.handle(t.agencyId, {
      name: 'audit.Record.Changed.v1',
      aggregateId: s['parent']!,
      payload: { recordType: 'person' },
    });
    await store.refresh(t.agencyId);
    expect(await ids('caseworker', 'Searchfield')).toEqual(before);
    // An index dropped altogether, then created empty: no usable search, so the API says
    // `available: false` and the page falls back to basic search (increment 181, video 1.7).
    const raw = async () =>
      (
        await api()
          .get('/api/v1/search?q=Searchfield')
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    await store.drop(t.agencyId);
    expect(await raw()).toMatchObject({ hits: [], available: false });
    await store.ensureIndex(t.agencyId, 'person');
    expect(await raw()).toMatchObject({ hits: [], available: false });
    const result = await indexing.reindex(t.agencyId);
    expect(result.get('person')!.indexed).toBeGreaterThanOrEqual(3);
    expect(result.get('report')!.indexed).toBe(1);
    expect(result.get('investigation')!.indexed).toBe(1);
    expect(new Set(await ids('caseworker', 'Searchfield'))).toEqual(new Set(before));
    // A stale entry: its record no longer exists.
    await store.apply(t.agencyId, [{ kind: 'person', removed: [], docs: [stale] }], 1);
    expect((await indexing.reindex(t.agencyId, ['person'])).get('person')!.removed).toBe(1);
  });
});
