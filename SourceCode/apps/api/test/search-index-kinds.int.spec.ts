import { PROVIDER_INTERFACE_GRANTS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SearchIndexing } from '../src/modules/search/internal/search-indexing.js';
import { SEARCH_STORE, type SearchStore } from '../src/modules/search/internal/search-store.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { drainToIndex } from './search-steps.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';
import { activeVendor } from './vendor-flow.js';

/**
 * Increment 164: the other kinds of entry. A service case (found by number and member names, only
 * by its worker), a provider and its household (provider read permission), a vendor (vendor read
 * permission, never by tax id) and a document's title and index fields (its record's read rule).
 * Needs PostgreSQL and OpenSearch; the document part also the object store. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const os = process.env['OPENSEARCH_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const SEARCH: [string, string] = ['search.global.read', 'read'];

describe.skipIf(!url || !os)('Search indexer: cases, providers, vendors, documents (increment 164)', () => {
  let t: T;
  let seq = 0;
  const s: Record<string, string> = {};
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const sql = <R extends Record<string, unknown>>(q: string, p: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, q, p);
  const ids = async (user: string, q: string, type?: string) =>
    (
      await api()
        .get(`/api/v1/search?${new URLSearchParams({ q, ...(type ? { type } : {}) })}`)
        .set(await as(user))
        .expect(200)
    ).body.hits.map((h: { id: string }) => h.id) as string[];

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        finworker: [...ROLE_GRANTS['finworker']!, SEARCH],
        fiscalsup: ROLE_GRANTS['fiscalsup']!,
        'provider-interface': PROVIDER_INTERFACE_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        finance: ['finworker'],
        fiscal: ['fiscalsup'],
        interface: ['provider-interface'],
      },
      {
        productDefaults: true,
        config: {
          OPENSEARCH_URL: os ?? '',
          ...(s3
            ? {
                S3_ENDPOINT: s3,
                S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
                S3_REGION: 'us-east-1',
                ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
                ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
              }
            : {}),
        },
      },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Kindfield');
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: services needed' })
      .expect(201);
    const [item] = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body.filter((a: { kind: string }) => a.kind === 'investigation.case-request');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
      .expect(201);
    const view = await api()
      .get(inv)
      .set(await as('caseworker'))
      .expect(200);
    s['case'] = view.body.connectedServiceCase.id;
    s['report'] = (
      await sql<{ report_id: string }>('SELECT report_id FROM investigation.investigation WHERE id = $1', [
        opened.investigationId,
      ])
    )[0]!.report_id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['caseNumber'] = (
      await sql<{ case_number: string }>('SELECT case_number FROM casework.service_case WHERE id = $1', [
        s['case'],
      ])
    )[0]!.case_number;
    s['provider'] = (
      await api()
        .put('/api/v1/provider/providers/by-external-id/SYN-PRV-164')
        .set({ ...(await as('interface')), 'If-Match': '0' })
        .send({
          name: 'SYN Maplefield Family Home',
          type: 'foster-home',
          county: 'SYN County',
          capacity: 2,
          licenceStatus: 'licensed',
        })
        .expect(200)
    ).body.id as string;
    s['vendor'] = await activeVendor(api, as, 'SYN Lakefield Services LLC', '12-3456164');
    seq = await drainToIndex(t, seq);
  }, 180_000);

  afterAll(async () => {
    if (t) await t.app.get<SearchStore>(SEARCH_STORE).drop(t.agencyId);
    await t?.close();
  });

  it('finds the service case by number and member name, for its worker only', async () => {
    expect((await ids('caseworker', s['caseNumber']!))[0]).toBe(s['case']);
    expect(await ids('caseworker', 'Rowan Kindfield', 'case')).toContain(s['case']);
    expect(await ids('otherWorker', s['caseNumber']!)).not.toContain(s['case']);
  });

  it('finds providers with the provider read and vendors with the vendor read, never by tax id', async () => {
    expect(await ids('caseworker', 'Maplefield', 'provider')).toEqual([s['provider']]);
    expect(await ids('caseworker', 'SYN-PRV-164')).toContain(s['provider']);
    // A caseworker has no vendor read; the finance worker finds the vendor by name and number.
    expect(await ids('caseworker', 'Lakefield')).not.toContain(s['vendor']);
    expect(await ids('finance', 'Lakefield', 'provider')).toContain(s['vendor']);
    expect((await ids('finance', 'SYN-6164'))[0]).toBe(s['vendor']);
    expect(await ids('finance', '12-3456164')).not.toContain(s['vendor']);
  });

  it.skipIf(!s3)(
    'finds a document by title and index fields, only where its record is readable',
    async () => {
      const ticket = await api()
        .post('/api/v1/documents/upload-requests')
        .set(await as('caseworker'))
        .send({
          categoryKey: 'case-records',
          subjectType: 'casework.service-case',
          subjectId: s['case'],
          title: 'SYN Quarterfield school letter',
          contentType: 'application/pdf',
          sizeBytes: 1024,
        })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
      const id = ticket.body.document.id as string;
      await sql(
        `UPDATE documents.document SET index_fields = '{"keywords": "SYN attendance"}' WHERE id = $1`,
        [id],
      );
      seq = await drainToIndex(t, seq);
      // The index fields set directly above are picked up by the next change or a reindex.
      await t.app.get(SearchIndexing).reindex(t.agencyId, ['document']);
      expect(await ids('caseworker', 'Quarterfield', 'document')).toEqual([id]);
      expect(await ids('caseworker', 'attendance', 'document')).toEqual([id]);
      expect(await ids('otherWorker', 'Quarterfield', 'document')).toEqual([]);
    },
  );
});
