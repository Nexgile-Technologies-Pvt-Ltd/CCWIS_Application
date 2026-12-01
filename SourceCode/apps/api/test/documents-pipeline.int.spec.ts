import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 68 (plan-next-tranche §1): an upload is completed by the uploader; the server hashes the
 * stored file, checks its size and has it scanned (dev-skip against the local object store); then
 * it downloads, and it cannot be completed again. Without a scanner the file stays pending and
 * cannot be downloaded. Needs the dev stack's object store (S3_ENDPOINT in .env). Synthetic file.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser>; subject?: string };
const GRANTS: [string, 'read' | 'use'][] = [
  ['documents.document.upload', 'use'],
  ['documents.document.read', 'read'],
  ['documents.category-case-records.access', 'use'],
  // Increment 140: the document's subject (a synthetic person) must be readable too.
  ['person.person.read', 'read'],
  ['person.person.use', 'use'],
];
const FILE = Buffer.from('%PDF-1.4\nSYN synthetic case letter for the pipeline test\n%%EOF\n');

describe.skipIf(!url || !s3)('Documents pipeline', () => {
  const tenants: T[] = [];
  const start = async (scanner: string) => {
    const t = (await startTenant(
      { worker: GRANTS },
      { uploader: ['worker'], other: ['worker'] },
      {
        config: {
          DOCUMENT_SCANNER: scanner,
          S3_ENDPOINT: s3!,
          S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
          S3_REGION: 'us-east-1',
          ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
          ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
        },
      },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO documents.document_category (id, agency_id, key, label, retention_class, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'case-records', 'Case records', 'case', $2, $2)`,
      [t.agencyId, t.users['uploader']!.id],
    );
    t.subject = (
      await request(t.app.getHttpServer())
        .post('/api/v1/persons')
        .set({ Authorization: `Bearer ${await t.token(t.users['uploader']!)}` })
        .send({ givenName: 'Sage', familyName: 'Synpipeline', birthDate: '2019-03-04' })
        .expect(201)
    ).body.id as string;
    tenants.push(t);
    return t;
  };
  const upload = async (t: T, body: Buffer) => {
    const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
    const ticket = (
      await request(t.app.getHttpServer())
        .post('/api/v1/documents/upload-requests')
        .set(await as('uploader'))
        .send({
          categoryKey: 'case-records',
          subjectType: 'person.person',
          subjectId: t.subject,
          title: 'SYN case letter',
          contentType: 'application/pdf',
          sizeBytes: FILE.length,
        })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201))
    ).body;
    const put = await fetch(ticket.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'application/pdf' },
      body,
    });
    return { id: ticket.document.id as string, stored: put.ok, as };
  };

  beforeAll(async () => {
    await start('dev-skip');
  });

  afterAll(async () => {
    for (const t of tenants) await t.close();
  });

  it('completes an upload: hash, size, scan; then it downloads and is fixed', async () => {
    const t = tenants[0]!;
    const api = () => request(t.app.getHttpServer());
    const { id, stored, as } = await upload(t, FILE);
    expect(stored).toBe(true);
    await api()
      .get(`/api/v1/documents/${id}/download`)
      .set(await as('uploader'))
      .expect(409);
    await api()
      .post(`/api/v1/documents/${id}/complete`)
      .set(await as('other'))
      .expect(403);
    const done = (
      await api()
        .post(`/api/v1/documents/${id}/complete`)
        .set(await as('uploader'))
        .expect(201)
    ).body;
    expect(done).toMatchObject({
      sha256: createHash('sha256').update(FILE).digest('hex'),
      sizeBytes: FILE.length,
      scanStatus: 'clean',
    });
    await api()
      .post(`/api/v1/documents/${id}/complete`)
      .set(await as('uploader'))
      .expect(409);
    const link = (
      await api()
        .get(`/api/v1/documents/${id}/download`)
        .set(await as('uploader'))
        .expect(200)
    ).body;
    const fetched = Buffer.from(await (await fetch(link.url)).arrayBuffer());
    expect(fetched.equals(FILE)).toBe(true);
  });

  it('refuses a file of another size than declared', async () => {
    const t = tenants[0]!;
    const { id, as } = await upload(t, Buffer.concat([FILE, Buffer.from('extra')]));
    await request(t.app.getHttpServer())
      .post(`/api/v1/documents/${id}/complete`)
      .set(await as('uploader'))
      .expect((r) => expect([422, 403]).toContain(r.status));
  });

  it('CPS-039: an upload that did not finish is given up by its uploader, or left out once expired', async () => {
    const t = tenants[0]!;
    const api = () => request(t.app.getHttpServer());
    const { id, as } = await upload(t, FILE);
    const listed = async () =>
      (
        await api()
          .get(`/api/v1/documents?subjectType=person.person&subjectId=${t.subject}`)
          .set(await as('uploader'))
          .expect(200)
      ).body.map((d: { id: string }) => d.id);
    // Another worker cannot give it up; its uploader can, and it leaves the list.
    await api()
      .post(`/api/v1/documents/${id}/abandon`)
      .set(await as('other'))
      .expect(403);
    expect(await listed()).toContain(id);
    await api()
      .post(`/api/v1/documents/${id}/abandon`)
      .set(await as('uploader'))
      .expect(201);
    expect(await listed()).not.toContain(id);
    // A completed document cannot be given up.
    const done = await upload(t, FILE);
    await api()
      .post(`/api/v1/documents/${done.id}/complete`)
      .set(await as('uploader'))
      .expect(201);
    await api()
      .post(`/api/v1/documents/${done.id}/abandon`)
      .set(await as('uploader'))
      .expect(403);
    // One never completed whose upload link has expired is left out (it can never be checked).
    const stale = await upload(t, FILE);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE documents.document SET created_at = now() - interval '10 minutes' WHERE id = $1`,
      [stale.id],
    );
    expect(await listed()).toEqual(expect.arrayContaining([done.id]));
    expect(await listed()).not.toContain(stale.id);
  });

  it('without a scanner the file stays pending and cannot be downloaded', async () => {
    const t = await start('none');
    const { id, as } = await upload(t, FILE);
    const done = (
      await request(t.app.getHttpServer())
        .post(`/api/v1/documents/${id}/complete`)
        .set(await as('uploader'))
        .expect(201)
    ).body;
    expect(done.scanStatus).toBe('pending');
    await request(t.app.getHttpServer())
      .get(`/api/v1/documents/${id}/download`)
      .set(await as('uploader'))
      .expect(409);
  });
});
