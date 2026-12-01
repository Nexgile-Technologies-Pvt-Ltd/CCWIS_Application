import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 140 (access follow-ups, part 2): a record's documents follow the record's read rule.
 * Listing, requesting an upload and downloading are refused to a caseworker the case is not
 * assigned to, to another intake worker on a restricted report and to everyone without
 * `casework.sealed.read` on a sealed case; the assigned worker keeps access. Upload URLs are only
 * signed (nothing is stored), and the scan result is set directly. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const FILE_BYTES = 1024;

describe.skipIf(!url || !s3)('Document access by subject (increment 140)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const sql = (text: string, params: unknown[] = []) => tenantQuery(t.pool, t.agencyId, text, params);
  const listPath = (type: string, id: string) => `/api/v1/documents?subjectType=${type}&subjectId=${id}`;
  /** Requests an upload and marks the file scanned clean (the pipeline is covered elsewhere). */
  const document = async (user: string, subjectType: string, subjectId: string) => {
    const ticket = await api()
      .post('/api/v1/documents/upload-requests')
      .set(await as(user))
      .send({
        categoryKey: 'case-records',
        subjectType,
        subjectId,
        title: 'SYN record letter',
        contentType: 'application/pdf',
        sizeBytes: FILE_BYTES,
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
    const id = ticket.body.document.id as string;
    await sql(
      `UPDATE documents.document SET scan_status = 'clean', completed_at = now(), sha256 = repeat('0', 64)
        WHERE id = $1`,
      [id],
    );
    return id;
  };
  /** Status of list, download and upload request for the user, with the refusal message. */
  const access = async (user: string, subjectType: string, subjectId: string, documentId: string) => {
    const out: string[] = [];
    const show = (r: { status: number; body: { message?: string } }) =>
      r.status === 200 || r.status === 201 ? String(r.status) : `${r.status} ${r.body.message}`;
    out.push(
      show(
        await api()
          .get(listPath(subjectType, subjectId))
          .set(await as(user)),
      ),
    );
    out.push(
      show(
        await api()
          .get(`/api/v1/documents/${documentId}/download`)
          .set(await as(user)),
      ),
    );
    out.push(
      show(
        await api()
          .post('/api/v1/documents/upload-requests')
          .set(await as(user))
          .send({
            categoryKey: 'case-records',
            subjectType,
            subjectId,
            title: 'SYN second letter',
            contentType: 'application/pdf',
            sizeBytes: FILE_BYTES,
          }),
      ),
    );
    return out;
  };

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
      {
        productDefaults: true,
        config: {
          S3_ENDPOINT: s3 ?? '',
          S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
          S3_REGION: 'us-east-1',
          ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
          ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
        },
      },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['investigation'] = opened.investigationId;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: ongoing services needed' })
      .expect(201);
    const approvals = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = approvals.body.find((a: { kind: string }) => a.kind === 'investigation.case-request');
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
    const [inquiry] = await sql('SELECT report_id FROM investigation.investigation WHERE id = $1', [
      s['investigation'],
    ]);
    s['report'] = inquiry!['report_id'] as string;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    // Each record's first document is added by the person it is assigned to.
    s['caseDoc'] = await document('caseworker', 'casework.service-case', s['case']!);
    s['invDoc'] = await document('caseworker', 'investigation.case', s['investigation']!);
    s['reportDoc'] = await document('intakeWorker', 'intake.report', s['report']!);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a caseworker cannot reach the documents of a case not assigned to them; the worker can', async () => {
    const notAssigned = Array(3).fill('403 This case is not assigned to you.');
    expect(await access('otherWorker', 'casework.service-case', s['case']!, s['caseDoc']!)).toEqual(
      notAssigned,
    );
    expect(await access('otherWorker', 'investigation.case', s['investigation']!, s['invDoc']!)).toEqual(
      notAssigned,
    );
    expect(await access('caseworker', 'casework.service-case', s['case']!, s['caseDoc']!)).toEqual([
      '200',
      '200',
      '201',
    ]);
    expect(await access('caseworker', 'investigation.case', s['investigation']!, s['invDoc']!)).toEqual([
      '200',
      '200',
      '201',
    ]);
    const listed = await api()
      .get(listPath('casework.service-case', s['case']!))
      .set(await as('caseworker'))
      .expect(200);
    expect(listed.body.map((d: { id: string }) => d.id)).toContain(s['caseDoc']);
  });

  it("a restricted report's documents are refused to another intake worker", async () => {
    expect(await access('otherIntake', 'intake.report', s['report']!, s['reportDoc']!)).toEqual([
      '200',
      '200',
      '201',
    ]);
    await sql('UPDATE intake.report SET restricted = true WHERE id = $1', [s['report']]);
    expect(await access('otherIntake', 'intake.report', s['report']!, s['reportDoc']!)).toEqual(
      Array(3).fill('403 This report is restricted.'),
    );
    // The worker who took the report still reads it; the case from it stays open to its worker.
    expect(await access('intakeWorker', 'intake.report', s['report']!, s['reportDoc']!)).toEqual([
      '200',
      '200',
      '201',
    ]);
    expect(await access('caseworker', 'casework.service-case', s['case']!, s['caseDoc']!)).toEqual([
      '200',
      '200',
      '201',
    ]);
    await sql('UPDATE intake.report SET restricted = false WHERE id = $1', [s['report']]);
  });

  it('refuses a subject type nobody registered and a missing record', async () => {
    const unknown = await api()
      .get(listPath('finance.payment', s['case']!))
      .set(await as('caseworker'))
      .expect(403);
    expect(unknown.body.message).toBe('Documents are not available for this kind of record.');
    await api()
      .get(listPath('casework.service-case', '0199c000-0000-7000-8000-0000000140aa'))
      .set(await as('caseworker'))
      .expect(404);
  });

  it("a sealed case's documents are refused without casework.sealed.read", async () => {
    await sql('UPDATE casework.service_case SET sealed_at = now() WHERE id = $1', [s['case']]);
    const sealed = Array(3).fill('403 This case is sealed.');
    expect(await access('caseworker', 'casework.service-case', s['case']!, s['caseDoc']!)).toEqual(sealed);
    // The case supervisor reads (list, download) but has no upload permission at all.
    expect(
      (await access('supervisor', 'casework.service-case', s['case']!, s['caseDoc']!)).slice(0, 2),
    ).toEqual(sealed.slice(0, 2));
    // The sealed-records permission lifts the seal, not the assignment rule.
    expect(await access('sealedWorker', 'casework.service-case', s['case']!, s['caseDoc']!)).toEqual(
      Array(3).fill('403 This case is not assigned to you.'),
    );
    await sql('UPDATE casework.service_case SET family_worker_id = $2 WHERE id = $1', [
      s['case'],
      t.users['sealedWorker']!.id,
    ]);
    expect(await access('sealedWorker', 'casework.service-case', s['case']!, s['caseDoc']!)).toEqual([
      '200',
      '200',
      '201',
    ]);
  });
});
