import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 69 (mn-wf-esignature; FR1.29, FR8.33; D-1, D-3): the family worker uploads a placement
 * agreement, makes an envelope for one child with two in-person signers, sends it; signatures are
 * captured in order (typed, then drawn) with an identity check and attestation; the case supervisor
 * executes it. A second envelope is refused after the stored file is swapped. Needs the dev stack's
 * object store. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const FILE = Buffer.from('%PDF-1.4\nSYN placement agreement for Rowan\n%%EOF\n');
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe.skipIf(!url || !s3)('E-signature', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const cw = async () => as('caseworker');
  const approve = async (user: string, kind: string, expected = 201) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(user))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(user))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect((r) => status(r, expected));
  };
  const s3Config = {
    DOCUMENT_SCANNER: 'dev-skip',
    S3_ENDPOINT: s3 ?? '',
    S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
    S3_REGION: 'us-east-1',
    ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
    ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
  };
  const uploadDocument = async () => {
    const ticket = (
      await api()
        .post('/api/v1/documents/upload-requests')
        .set(await cw())
        .send({
          categoryKey: 'signed-agreements',
          subjectType: 'casework.service-case',
          subjectId: s['case'],
          title: 'SYN placement agreement',
          contentType: 'application/pdf',
          sizeBytes: FILE.length,
        })
        .expect((r) => status(r, 201))
    ).body;
    await fetch(ticket.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'application/pdf' },
      body: FILE,
    });
    await api()
      .post(`/api/v1/documents/${ticket.document.id}/complete`)
      .set(await cw())
      .expect((r) => status(r, 201));
    return ticket.document.id as string;
  };
  const envelope = async (documentId: string) =>
    (
      await api()
        .post(`/api/v1/esign/cases/${s['case']}/envelopes`)
        .set(await cw())
        .send({
          documentId,
          childPersonId: s['child'],
          title: 'SYN placement agreement',
          signers: [
            { role: 'parent', name: 'SYN Morgan Fieldstone', delivery: 'in-person' },
            { role: 'worker', name: 'SYN Case Worker', delivery: 'in-person' },
          ],
        })
        .expect((r) => status(r, 201))
    ).body.id as string;
  const view = async () =>
    (
      await api()
        .get(`/api/v1/esign/cases/${s['case']}/envelopes`)
        .set(await cw())
        .expect(200)
    ).body;
  const sign = async (envId: string, signerId: string, body: Record<string, unknown>, expected = 201) =>
    api()
      .post(`/api/v1/esign/envelopes/${envId}/signers/${signerId}/sign`)
      .set(await cw())
      .send({ identityCheck: 'photo-id', attested: true, ...body })
      .expect((r) => status(r, expected));

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        // Increment 161: the worker may delete documents, so the envelope's refusal is what is tested.
        caseworker: [...ROLE_GRANTS['caseworker']!, ['documents.document.delete', 'use']],
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        other: ['caseworker'],
      },
      { productDefaults: true, config: s3Config },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: placement agreement to sign' })
      .expect(201);
    await approve('supervisor', 'investigation.case-request');
    s['case'] = (
      await api()
        .get(inv)
        .set(await cw())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('collects the signatures in order and the supervisor executes the envelope', async () => {
    const documentId = await uploadDocument();
    await api()
      .post(`/api/v1/esign/cases/${s['case']}/envelopes`)
      .set(await cw())
      .send({
        documentId,
        childPersonId: '0199c000-0000-7000-8000-0000000069x1',
        title: 'SYN wrong child',
        signers: [{ role: 'parent', name: 'SYN Parent', delivery: 'in-person' }],
      })
      .expect(422);
    // Increment 70: the case's documents, by subject.
    const docs = (
      await api()
        .get(`/api/v1/documents?subjectType=casework.service-case&subjectId=${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body;
    expect(docs).toEqual([expect.objectContaining({ id: documentId, completed: true, scanStatus: 'clean' })]);
    const id = await envelope(documentId);
    await api()
      .post(`/api/v1/esign/envelopes/${id}/transitions/send`)
      .set(await as('other'))
      .expect(403);
    await api()
      .post(`/api/v1/esign/envelopes/${id}/transitions/send`)
      .set(await cw())
      .expect(201);
    const [env] = (await view()).envelopes;
    const [parent, worker] = env.signers;
    expect(env).toMatchObject({
      status: 'out-for-signature',
      documentSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    // In order; the typed name must match; the attestation is required.
    await sign(id, worker.id, { method: 'typed', typedName: 'SYN Case Worker' }, 422);
    await sign(id, parent.id, { method: 'typed', typedName: 'SYN Someone Else' }, 422);
    await sign(id, parent.id, { method: 'typed', typedName: 'SYN Morgan Fieldstone', attested: false }, 422);
    await sign(id, parent.id, { method: 'typed', typedName: 'SYN Morgan Fieldstone' });
    await sign(
      id,
      worker.id,
      { method: 'drawn', typedName: 'SYN Case Worker', drawnImage: 'not-an-image' },
      422,
    );
    await sign(id, worker.id, { method: 'drawn', typedName: 'SYN Case Worker', drawnImage: PNG });
    const signed = (await view()).envelopes[0];
    expect(signed.status).toBe('signed');
    expect(signed.signers.map((x: { method: string; drawn: boolean }) => [x.method, x.drawn])).toEqual([
      ['typed', false],
      ['drawn', true],
    ]);
    const certificate = async (status: number) =>
      api()
        .get(`/api/v1/esign/envelopes/${id}/certificate`)
        .set(await cw())
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
    await certificate(422);
    await approve('supervisor', 'esign.execution');
    expect((await view()).envelopes[0]).toMatchObject({
      status: 'executed',
      executedBy: t.users['supervisor']!.id,
    });
    // Q70-1 (increment 76): the signature certificate for court, re-verified against the file.
    const cert = (await certificate(200)).body;
    expect(cert).toMatchObject({
      title: env.title,
      caseNumber: expect.stringMatching(/^SVC-/),
      document: { sha256: env.documentSha256, unchanged: true },
      executedBy: expect.any(String),
    });
    expect(
      cert.signers.map((x: { name: string; method: string; hashMatches: boolean; attested: boolean }) => [
        x.name,
        x.method,
        x.hashMatches,
        x.attested,
      ]),
    ).toEqual([
      ['SYN Morgan Fieldstone', 'typed', true, true],
      ['SYN Case Worker', 'drawn', true, true],
    ]);
    await api()
      .get(`/api/v1/esign/envelopes/${id}/certificate`)
      .set(await as('other'))
      .expect(403);
  });

  it('refuses a signature once the stored file has been swapped', async () => {
    const documentId = await uploadDocument();
    const id = await envelope(documentId);
    await api()
      .post(`/api/v1/esign/envelopes/${id}/transitions/send`)
      .set(await cw())
      .expect(201);
    const [row] = await tenantQuery<{ object_key: string }>(
      t.pool,
      t.agencyId,
      'SELECT object_key FROM documents.document WHERE id = $1',
      [documentId],
    );
    const key = row!.object_key;
    const client = new S3Client({
      region: 'us-east-1',
      endpoint: s3,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env['S3_ACCESS_KEY'] ?? '',
        secretAccessKey: process.env['S3_SECRET_KEY'] ?? '',
      },
    });
    await client.send(
      new PutObjectCommand({
        Bucket: s3Config.S3_BUCKET,
        Key: key,
        Body: Buffer.from('SYN tampered agreement'),
      }),
    );
    const env = (await view()).envelopes.find((e: { id: string }) => e.id === id);
    await sign(id, env.signers[0].id, { method: 'typed', typedName: 'SYN Morgan Fieldstone' }, 422);
  });

  it('increment 161: a new version supersedes the signed one; the envelope keeps its version', async () => {
    const documentId = await uploadDocument();
    const id = await envelope(documentId);
    await api()
      .post(`/api/v1/esign/envelopes/${id}/transitions/send`)
      .set(await cw())
      .expect(201);
    const V2 = Buffer.from('%PDF-1.4\nSYN placement agreement, amended\n%%EOF\n');
    const ask = (
      await api()
        .post(`/api/v1/documents/${documentId}/versions`)
        .set(await cw())
        .send({ contentType: 'application/pdf', sizeBytes: V2.length, changeNote: 'SYN amended' })
        .expect((r) => status(r, 201))
    ).body;
    await fetch(ask.uploadUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: V2 });
    await api()
      .post(`/api/v1/documents/${documentId}/versions/${ask.versionNumber}/complete`)
      .set(await cw())
      .expect((r) => status(r, 201));
    // The signers still sign version 1, which is unchanged; the document now shows version 2.
    const env = (await view()).envelopes.find((e: { id: string }) => e.id === id);
    await sign(id, env.signers[0].id, { method: 'typed', typedName: 'SYN Morgan Fieldstone' });
    const versions = (
      await api()
        .get(`/api/v1/documents/${documentId}/versions`)
        .set(await cw())
        .expect(200)
    ).body as { number: number; current: boolean; sha256: string }[];
    expect(versions.find((v) => v.number === 1)?.sha256).toBe(env.documentSha256);
    expect(versions.find((v) => v.current)?.number).toBe(2);
    // A document an envelope was made for is never deleted.
    const [doc] = (
      await api()
        .get(`/api/v1/documents?subjectType=casework.service-case&subjectId=${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body.filter((d: { id: string }) => d.id === documentId);
    await api()
      .delete(`/api/v1/documents/${documentId}`)
      .set(await cw())
      .set('If-Match', String(doc.version))
      .send({ reason: 'SYN cleanup' })
      .expect((r) => status(r, 422));
  });
});
