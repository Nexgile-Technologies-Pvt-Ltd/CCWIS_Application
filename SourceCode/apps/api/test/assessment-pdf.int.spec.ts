import { CANS_F, DV_LETHALITY, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pdfText } from '../src/common/assessment-pdf/pdf-text.fixture.js';
import { instrumentAnswers, SIGNATURE } from './instrument-answers.js';
import { caseView, openCase } from './oohc-flow.js';
import { exitSurveyAnswers } from './screening-answers.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 223 (A-5): the server-generated assessment PDF on both cases — streamed as an
 * attachment named after the template, the case and the date; the questions and answers in it; a
 * stepper form, a CANS with its summary sheet; refused to a worker not on the case; each download
 * audited and not listed in the assessment's history. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = Record<string, unknown> & { id: string; history: { status: string }[] };

describe.skipIf(!url)('assessment PDF on both cases (increment 223)', { timeout: 240_000 }, () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const s: Record<string, string> = {};

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Pdfsynthetic');
    const [inv] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT i.id FROM investigation.investigation i JOIN casework.service_case c ON c.report_id = i.report_id
        WHERE c.id = $1`,
      [opened.caseId],
    );
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent, cps: inv!.id });
  });

  afterAll(async () => {
    await t?.close();
  });

  const post = async (path: string, body: object, expected: number, who = 'caseworker') =>
    api()
      .post(path)
      .set(await as(who))
      .send(body)
      .expect((r) => status(r, expected));
  /** The PDF bytes (or the error body) of a GET. */
  const download = async (path: string, who = 'caseworker') =>
    api()
      .get(path)
      .set(await as(who))
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const people = () => ({ 'case.persons': s['parent']!, 'case.children': s['child']! });
  const svcItems = async () => (await caseView(api, as, s['case']!)).assessments.items as Item[];
  const svcPdf = (id: string) => `/api/v1/casework/assessments/${id}/pdf`;

  async function approvedOnServiceCase(template: string, answers: object): Promise<string> {
    const sent = await post(`/api/v1/casework/cases/${s['case']}/assessments`, { template, answers }, 201);
    await post(
      `/api/v1/casework/assessments/${sent.body.id}/review`,
      { status: 'accepted', signature: SIGNATURE },
      201,
      'supervisor',
    );
    return sent.body.id as string;
  }

  it('service case: a stepper form (lethality screen) as an audited PDF attachment', async () => {
    const id = await approvedOnServiceCase('lap', {
      ...instrumentAnswers(DV_LETHALITY, people()),
      q1: 'yes',
    });
    const caseNumber = (await caseView(api, as, s['case']!)).caseNumber as string;
    const r = await download(svcPdf(id));
    status(r, 200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['content-disposition']).toMatch(
      new RegExp(`^attachment; filename="lap-${caseNumber}-\\d{4}-\\d{2}-\\d{2}\\.pdf"$`),
    );
    const { text } = await pdfText(r.body as Buffer);
    const flat = text.replace(/\s+/g, ' ');
    expect(flat).toContain(caseNumber);
    expect(flat).toContain('Approved');
    expect(flat).toContain(`Step 1 of ${DV_LETHALITY.sections.length}`);
    const q1 = DV_LETHALITY.sections.flatMap((x) => x.fields).find((f) => f.key === 'q1')!;
    expect(flat).toContain(q1.label.split(' ').slice(0, 4).join(' '));
    expect(flat).toContain('Supervisor Signature');
    expect(flat).toContain('CONFIDENTIAL');
    const audit = await tenantQuery<{ after: { assessmentId: string; format: string } }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'casework.assessment-downloaded' AND entity_id = $1`,
      [s['case']],
    );
    expect(audit.map((a) => a.after)).toContainEqual(
      expect.objectContaining({ assessmentId: id, format: 'pdf' }),
    );
    const item = (await svcItems()).find((i) => i.id === id)!;
    expect(item.history.map((h) => h.status)).not.toContain('downloaded');
  });

  it('service case: a CANS prints its summary sheet', async () => {
    const id = await approvedOnServiceCase('cans-f', {
      ...instrumentAnswers(CANS_F, people()),
      noCaregiver: true,
      caregivers: [],
    });
    const r = await download(svcPdf(id));
    status(r, 200);
    const flat = (await pdfText(r.body as Buffer)).text.replace(/\s+/g, ' ');
    expect(flat).toContain('Summary Sheet');
    expect(flat).toContain('Actionable needs 0 action, 0 immediate');
    expect(flat).toContain('Child 1:');
  });

  it('CPS case: the PDF of a completed exit survey, audited on the CPS case', async () => {
    const base = `/api/v1/investigation/cases/${s['cps']}`;
    const survey = await post(
      `${base}/assessments`,
      { type: 'ready-by-21-exit-survey', answers: exitSurveyAnswers(s['child']!) },
      201,
    );
    const r = await download(`${base}/assessments/${survey.body.id}/pdf`);
    status(r, 200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toMatch(
      /^attachment; filename="ready-by-21-exit-survey-.+\.pdf"$/,
    );
    const flat = (await pdfText(r.body as Buffer)).text.replace(/\s+/g, ' ');
    expect(flat).toContain('Completed');
    expect(flat).toContain('Completed Date Time');
    const audit = await tenantQuery<{ n: string }>(
      t.pool,
      t.agencyId,
      `SELECT count(*) AS n FROM audit.audit_event
        WHERE action = 'investigation.assessment-downloaded' AND entity_id = $1 AND after->>'assessmentId' = $2`,
      [s['cps'], survey.body.id],
    );
    expect(Number(audit[0]!.n)).toBe(1);
  });

  it('refuses a worker who is not on the case, and an unknown assessment', async () => {
    const [svc] = await svcItems();
    status(await download(svcPdf(svc!.id), 'otherWorker'), 403);
    const cps = (
      await api()
        .get(`/api/v1/investigation/cases/${s['cps']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body.assessments as Item[];
    status(
      await download(`/api/v1/investigation/cases/${s['cps']}/assessments/${cps[0]!.id}/pdf`, 'otherWorker'),
      403,
    );
    status(await download(svcPdf('01900000-0000-7000-8000-000000000000')), 404);
    const refused = await tenantQuery<{ n: string }>(
      t.pool,
      t.agencyId,
      `SELECT count(*) AS n FROM audit.audit_event WHERE action LIKE '%.assessment-downloaded' AND actor_id = $1`,
      [t.users['otherWorker']!.id],
    );
    expect(Number(refused[0]!.n)).toBe(0);
  });
});
