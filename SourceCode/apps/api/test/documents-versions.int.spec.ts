import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnitOfWork } from '../src/infrastructure/unit-of-work.js';
import { DocumentRetention } from '../src/modules/documents/internal/document-retention.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 161: index fields per document category (`documents.index-fields`), versions (same
 * document id, history, earlier versions readable by the same rule), and legal holds (a supervisor
 * places and releases them; a held document cannot be deleted, superseded, re-indexed or purged by
 * retention). Every route applies the category and subject read rule (increment 140). Needs the dev
 * stack's object store. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type G = [string, 'read' | 'use'][];
const DOCS: G = [
  ['documents.document.upload', 'use'],
  ['documents.document.read', 'read'],
  ['config.code-table.read', 'read'],
];
const CATEGORY: G = [['documents.category-case-records.access', 'use']];
const PERSON: G = [
  ['person.person.read', 'read'],
  ['person.person.use', 'use'],
];
const V1 = Buffer.from('%PDF-1.4\nSYN school letter, first version\n%%EOF\n');
const V2 = Buffer.from('%PDF-1.4\nSYN school letter, corrected second version\n%%EOF\n');

describe.skipIf(!url || !s3)('Documents: index fields, versions, legal holds', () => {
  let t: T;
  const p: Record<string, string> = {};
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const put = (uploadUrl: string, body: Buffer) =>
    fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body });
  const upload = async (indexFields: Record<string, unknown> = {}, expected = 201) => {
    const r = await api()
      .post('/api/v1/documents/upload-requests')
      .set(await as('worker'))
      .send({
        categoryKey: 'case-records',
        subjectType: 'person.person',
        subjectId: p['a'],
        title: 'SYN school letter',
        contentType: 'application/pdf',
        sizeBytes: V1.length,
        indexFields,
      })
      .expect(status(expected));
    if (expected !== 201) return '';
    await put(r.body.uploadUrl, V1);
    await api()
      .post(`/api/v1/documents/${r.body.document.id}/complete`)
      .set(await as('worker'))
      .expect(status(201));
    return r.body.document.id as string;
  };
  const list = async (user = 'worker') =>
    (
      await api()
        .get(`/api/v1/documents?subjectType=person.person&subjectId=${p['a']}`)
        .set(await as(user))
        .expect(status(200))
    ).body as {
      id: string;
      version: number;
      currentVersion: number;
      indexFields: Record<string, unknown>;
      holds: { id: string; version: number; reason: string | null }[];
    }[];
  const doc = async (id: string, user = 'worker') => (await list(user)).find((d) => d.id === id)!;
  const remove = async (id: string, expected: number) => {
    const version = String((await doc(id)).version);
    return api()
      .delete(`/api/v1/documents/${id}`)
      .set(await as('worker'))
      .set('If-Match', version)
      .send({ reason: 'SYN filed on the wrong person' })
      .expect(status(expected));
  };
  const hold = async (body: Record<string, unknown>, expected = 201) =>
    (
      await api()
        .post('/api/v1/documents/legal-holds')
        .set(await as('sup'))
        .send(body)
        .expect(status(expected))
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        worker: [...DOCS, ...CATEGORY, ...PERSON, ['documents.document.delete', 'use']],
        sup: [...DOCS, ...CATEGORY, ...PERSON, ['documents.legal-hold.use', 'use']],
        noPerson: [...DOCS, ...CATEGORY],
        noCategory: [...DOCS, ...PERSON],
      },
      { worker: ['worker'], sup: ['sup'], noPerson: ['noPerson'], noCategory: ['noCategory'] },
      {
        productDefaults: true,
        config: {
          DOCUMENT_SCANNER: 'dev-skip',
          S3_ENDPOINT: s3!,
          S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
          S3_REGION: 'us-east-1',
          ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
          ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
        },
      },
    )) as T;
    for (const [k, given] of [
      ['a', 'Sage'],
      ['b', 'Rowan'],
    ] as const)
      p[k] = (
        await api()
          .post('/api/v1/persons')
          .set(await as('worker'))
          .send({ givenName: given, familyName: 'Synversion', birthDate: '2016-05-06' })
          .expect(status(201))
      ).body.id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('index fields come from the category, are checked, stored and changed with If-Match', async () => {
    const fields = async (category: string) =>
      (
        await api()
          .get(`/api/v1/documents/index-fields?category=${category}`)
          .set(await as('worker'))
          .expect(status(200))
      ).body as { field: string; type: string; codeTable: string | null }[];
    const records = await fields('case-records');
    expect(records.map((f) => f.field)).toEqual([
      'document-date',
      'document-type',
      'received-from',
      'persons',
      'keywords',
    ]);
    expect(records.find((f) => f.field === 'document-type')?.codeTable).toBe('document-type-case-records');
    expect((await fields('court')).find((f) => f.field === 'document-type')?.codeTable).toBe(
      'document-type-court',
    );
    // A court document type is not a case-records type; unknown fields and non-dates are refused.
    await upload({ 'document-type': 'petition' }, 422);
    await upload({ colour: 'blue' }, 422);
    await upload({ 'document-date': 'last week' }, 422);
    const id = await upload({
      'document-type': 'letter',
      'document-date': '2026-10-01',
      'received-from': 'SYN Elementary School',
      persons: [p['b']],
      keywords: ['school', 'attendance', 'school'],
    });
    const stored = await doc(id);
    expect(stored.indexFields).toEqual({
      'document-type': 'letter',
      'document-date': '2026-10-01',
      'received-from': 'SYN Elementary School',
      persons: [p['b']],
      keywords: ['school', 'attendance'],
    });
    const edit = (version: number | null, expected: number) => {
      const r = api().put(`/api/v1/documents/${id}/index`);
      return as('worker').then((h) =>
        (version === null ? r.set(h) : r.set(h).set('If-Match', String(version)))
          .send({ indexFields: { ...stored.indexFields, keywords: ['report card'] } })
          .expect(status(expected)),
      );
    };
    await edit(null, 422);
    await edit(stored.version - 1, 409);
    expect((await edit(stored.version, 200)).body.indexFields.keywords).toEqual(['report card']);
    // The subject read rule applies to the index edit too.
    await api()
      .put(`/api/v1/documents/${id}/index`)
      .set(await as('noPerson'))
      .set('If-Match', String(stored.version + 1))
      .send({ indexFields: {} })
      .expect(status(403));
  });

  it('a new version keeps the document id; the history and earlier versions follow the same rule', async () => {
    const id = await upload();
    const ask = await api()
      .post(`/api/v1/documents/${id}/versions`)
      .set(await as('worker'))
      .send({ contentType: 'application/pdf', sizeBytes: V2.length, changeNote: 'SYN corrected date' })
      .expect(status(201));
    expect(ask.body.versionNumber).toBe(2);
    await put(ask.body.uploadUrl, V2);
    // Until the new version is completed the document still shows version 1.
    expect((await doc(id)).currentVersion).toBe(1);
    await api()
      .post(`/api/v1/documents/${id}/versions/2/complete`)
      .set(await as('sup'))
      .expect(status(403));
    await api()
      .post(`/api/v1/documents/${id}/versions/2/complete`)
      .set(await as('worker'))
      .expect(status(201));
    expect((await doc(id)).currentVersion).toBe(2);
    const history = (
      await api()
        .get(`/api/v1/documents/${id}/versions`)
        .set(await as('worker'))
        .expect(status(200))
    ).body as { number: number; current: boolean; sha256: string; sizeBytes: number; uploadedBy: string }[];
    expect(history.map((v) => [v.number, v.current, v.sizeBytes])).toEqual([
      [2, true, V2.length],
      [1, false, V1.length],
    ]);
    expect(history[0]!.sha256).not.toBe(history[1]!.sha256);
    expect(history[0]!.uploadedBy).toBeTruthy();
    const bytes = async (path: string) => {
      const link = await api()
        .get(`/api/v1/documents/${id}/${path}`)
        .set(await as('worker'))
        .expect(status(200));
      return Buffer.from(await (await fetch(link.body.url)).arrayBuffer());
    };
    expect((await bytes('versions/1/download')).equals(V1)).toBe(true);
    expect((await bytes('download')).equals(V2)).toBe(true);
    // Without the record (person read) or the category, neither the history nor a version opens.
    for (const user of ['noPerson', 'noCategory'])
      for (const path of ['versions', 'versions/1/download'])
        await api()
          .get(`/api/v1/documents/${id}/${path}`)
          .set(await as(user))
          .expect(status(403));
  });

  it('a legal hold blocks delete, new versions and index changes until it is released', async () => {
    const id = await upload();
    await api()
      .post('/api/v1/documents/legal-holds')
      .set(await as('worker'))
      .send({ documentId: id, reason: 'SYN pending litigation' })
      .expect(status(403));
    await hold({ documentId: id }, 422);
    await hold({ documentId: id, reason: 'SYN pending litigation' });
    await hold({ documentId: id, reason: 'SYN again' }, 422);
    const held = await doc(id);
    expect(held.holds).toHaveLength(1);
    // The reason is shown only to those who may place holds.
    expect(held.holds[0]!.reason).toBeNull();
    expect((await doc(id, 'sup')).holds[0]!.reason).toBe('SYN pending litigation');
    await remove(id, 422);
    await api()
      .post(`/api/v1/documents/${id}/versions`)
      .set(await as('worker'))
      .send({ contentType: 'application/pdf', sizeBytes: V2.length })
      .expect(status(422));
    await api()
      .put(`/api/v1/documents/${id}/index`)
      .set(await as('worker'))
      .set('If-Match', String(held.version))
      .send({ indexFields: { keywords: ['changed'] } })
      .expect(status(422));
    const h = held.holds[0]!;
    const release = async (user: string, expected: number, body: Record<string, unknown>) =>
      api()
        .post(`/api/v1/documents/legal-holds/${h.id}/release`)
        .set(await as(user))
        .set('If-Match', String(h.version))
        .send(body)
        .expect(status(expected));
    await release('worker', 403, { reason: 'SYN settled' });
    await release('sup', 422, {});
    await release('sup', 201, { reason: 'SYN settled' });
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_type = 'documents.legal-hold' AND entity_id = $1 ORDER BY seq`,
      [h.id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'document.legal-hold-placed',
      'document.legal-hold-released',
    ]);
    await remove(id, 200);
    expect((await list()).some((d) => d.id === id)).toBe(false);
  });

  it("a hold on a person's documents covers what is about them, and retention purge skips it", async () => {
    const about = await upload({ persons: [p['b']] });
    const plain = await upload();
    const personHold = await hold({ subjectType: 'person.person', subjectId: p['b'], reason: 'SYN audit' });
    expect(personHold.scope).toBe('subject');
    const onPerson = (
      await api()
        .get(`/api/v1/documents/legal-holds?subjectType=person.person&subjectId=${p['b']}`)
        .set(await as('worker'))
        .expect(status(200))
    ).body;
    expect(onPerson).toEqual([expect.objectContaining({ id: personHold.id, reason: null })]);
    await api()
      .get(`/api/v1/documents/legal-holds?subjectType=person.person&subjectId=${p['b']}`)
      .set(await as('noPerson'))
      .expect(status(403));
    await remove(about, 422);
    // Retention: keep case records for one year; both documents were uploaded three years ago.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE config.configuration_version v SET payload = jsonb_set(v.payload, '{rules,0,then,years}', '1')
         FROM config.configuration_object o WHERE v.object_id = o.id AND o.key = 'documents.retention'`,
    );
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE documents.document SET created_at = now() - interval '3 years' WHERE id = ANY($1::uuid[])`,
      [[about, plain]],
    );
    const result = await t.app
      .get(UnitOfWork)
      .run({ agencyId: t.agencyId, userId: t.users['sup']!.id, correlationId: 'syn-retention' }, (tx) =>
        t.app.get(DocumentRetention).purge(tx),
      );
    expect(result).toMatchObject({ purged: 1, held: 1 });
    const left = (await list()).map((d) => d.id);
    expect(left).toContain(about);
    expect(left).not.toContain(plain);
    const [purged] = await tenantQuery<{ purged_at: Date | null; delete_reason: string }>(
      t.pool,
      t.agencyId,
      'SELECT purged_at, delete_reason FROM documents.document WHERE id = $1',
      [plain],
    );
    expect(purged).toMatchObject({ purged_at: expect.any(Date), delete_reason: 'retention' });
  });
});
