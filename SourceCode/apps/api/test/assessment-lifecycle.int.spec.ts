import { ASSESSMENT_REQUIRED_DOCUMENTS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { caseView, openCase } from './oohc-flow.js';
import { exitSurveyAnswers } from './screening-answers.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 201: ONE assessment lifecycle on the service case and the CPS case — program-assignment
 * gating (A-3), completed on save (A-4), delete a draft, copy pre-filled (A-8), the supervisor's
 * review on the record with signature (A-10), rejected edited in place and resent (A-7), legacy
 * types only with instances (A-17) and the required-documents checklist (A-18). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Template = { template: string; offered: boolean; count: number; lastStatus: string | null };
type Item = Record<string, unknown> & { id: string; template?: string; type?: string; status: string };
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const PLACEHOLDER = {
  completedOn: '2026-10-20',
  summary: 'SYN: the agency form was completed.',
  caseworkerSignature: SIGNATURE,
};

describe.skipIf(!url)('assessment lifecycle on both cases (increment 201)', { timeout: 240_000 }, () => {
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
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Lifecycleboth');
    const [inv] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT i.id FROM investigation.investigation i JOIN casework.service_case c ON c.report_id = i.report_id
        WHERE c.id = $1`,
      [opened.caseId],
    );
    Object.assign(s, { case: opened.caseId, child: opened.child, cps: inv!.id });
  });

  afterAll(async () => {
    await t?.close();
  });

  const svc = () => `/api/v1/casework`;
  const items = async (who = 'caseworker') =>
    (await caseView(api, as, s['case']!, who)).assessments.items as Item[];
  const templates = async () => (await caseView(api, as, s['case']!)).assessments.templates as Template[];
  const post = async (path: string, body: object, expected: number, who = 'caseworker') =>
    api()
      .post(path)
      .set(await as(who))
      .send(body)
      .expect((r) => status(r, expected));

  it('service case: gating by program area, completed on save, delete a draft, copy (A-3, A-4, A-8, A-17)', async () => {
    const list = await templates();
    const by = Object.fromEntries(list.map((x) => [x.template, x]));
    expect(by['safe-c-ohp']).toMatchObject({ offered: false, count: 0 });
    expect(by['facilitated-meeting-referral']).toMatchObject({ offered: true, lastStatus: null });
    expect(by['risk-assessment-legacy']).toBeUndefined(); // A-17: no prior instance, not listed.
    const refused = await post(
      `${svc()}/cases/${s['case']}/assessments`,
      { template: 'safe-c-ohp', answers: {} },
      422,
    );
    expect(refused.body.details[0]).toMatchObject({ code: 'NOT_OFFERED' });

    // An out-of-home program assignment on the case offers the out-of-home version.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO person.program_assignment (id, agency_id, person_id, record_type, record_id, program_area,
         start_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'casework.service-case', $3, 'out-of-home', current_date - 1, $4, $4)`,
      [t.agencyId, s['child'], s['case'], t.users['caseworker']!.id],
    );
    expect((await templates()).find((x) => x.template === 'safe-c-ohp')).toMatchObject({ offered: true });

    // A-4: the exit survey needs no approval: completed on save, nothing in the supervisor's inbox.
    const survey = await post(
      `${svc()}/cases/${s['case']}/assessments`,
      // Increment 206: the real exit survey (a youth who is not eligible answers no questions).
      { template: 'ready-by-21-exit-survey', answers: exitSurveyAnswers(s['child']!) },
      201,
    );
    expect(survey.body).toMatchObject({ status: 'completed' });
    const inbox = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(JSON.stringify(inbox.body)).not.toContain(survey.body.id);
    expect((await items()).find((i) => i.id === survey.body.id)).toMatchObject({ status: 'completed' });

    // A-8: delete a draft (only a draft); a deleted draft is gone from the case.
    const draft = await post(
      `${svc()}/cases/${s['case']}/assessments`,
      { template: 'facilitated-meeting-referral', draft: true, answers: { summary: 'SYN draft' } },
      201,
    );
    const version = (await items()).find((i) => i.id === draft.body.id)!['version'];
    await api()
      .delete(`${svc()}/assessments/${draft.body.id}`)
      .set(await as('caseworker'))
      .set('If-Match', String(version))
      .expect((r) => status(r, 200));
    expect((await items()).some((i) => i.id === draft.body.id)).toBe(false);
    const surveyVersion = (await items()).find((i) => i.id === survey.body.id)!['version'];
    await api()
      .delete(`${svc()}/assessments/${survey.body.id}`)
      .set(await as('caseworker'))
      .set('If-Match', String(surveyVersion))
      .expect((r) => status(r, 422));

    // A-8: copy the completed survey to a new draft, pre-filled without the signature.
    const copy = await post(`${svc()}/assessments/${survey.body.id}/copy`, {}, 201);
    const copied = (await items()).find((i) => i.id === copy.body.id)!;
    expect(copied).toMatchObject({
      status: 'draft',
      copiedFrom: survey.body.id,
      template: 'ready-by-21-exit-survey',
    });
    expect(copied['answers']).toMatchObject({ eligible: 'no-runaway' });
    expect(copied['answers']).not.toHaveProperty('caseworkerSignature');
    expect((await templates()).find((x) => x.template === 'ready-by-21-exit-survey')).toMatchObject({
      count: 2,
      lastStatus: 'draft',
    });
  });

  it('service case: the supervisor reviews on the record, rejects, the worker edits in place, accepted (A-7, A-10)', async () => {
    const sent = await post(
      `${svc()}/cases/${s['case']}/assessments`,
      { template: 'shelter-care-authorization', answers: PLACEHOLDER },
      201,
    );
    expect(sent.body.status).toBe('submitted');
    const review = `${svc()}/assessments/${sent.body.id}/review`;
    await post(review, {}, 403); // The worker cannot review.
    const missing = await post(review, { comments: 'SYN' }, 422, 'supervisor');
    expect(missing.body.details[0]).toMatchObject({ message: 'Please select Assessment Status' });
    await post(
      review,
      { status: 'rejected', comments: 'SYN: add the visit date.', signature: SIGNATURE },
      201,
      'supervisor',
    );
    let item = (await items()).find((i) => i.id === sent.body.id)!;
    expect(item).toMatchObject({
      status: 'returned',
      decisionNote: 'SYN: add the visit date.',
      supervisorSignature: SIGNATURE,
    });

    await api()
      .put(`${svc()}/assessments/${sent.body.id}`)
      .set(await as('caseworker'))
      .set('If-Match', String(item['version']))
      .send({ answers: { ...PLACEHOLDER, summary: 'SYN: visit on 2026-10-19.' } })
      .expect((r) => status(r, 200));
    await post(`${svc()}/assessments/${sent.body.id}/submit`, {}, 201);
    await post(review, { status: 'accepted', signature: SIGNATURE }, 201, 'supervisor');
    item = (await items()).find((i) => i.id === sent.body.id)!;
    expect(item).toMatchObject({ status: 'approved', decidedByName: expect.any(String) });
    expect((item['history'] as { status: string }[]).map((h) => h.status)).toEqual([
      'submitted',
      'returned',
      'revised',
      'resubmitted',
      'approved',
    ]);
  });

  it('service case: a required document is attached from the form before submitting (A-18)', async () => {
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: ASSESSMENT_REQUIRED_DOCUMENTS.key,
      payload: {
        ...ASSESSMENT_REQUIRED_DOCUMENTS,
        version: ASSESSMENT_REQUIRED_DOCUMENTS.version + 1,
        rules: [
          {
            id: 'sila-lease',
            when: [{ eq: 'shelter-care-authorization' }],
            then: { document: 'lease', label: 'the lease', category: 'syn-lease', required: true },
          },
        ],
      },
    });
    const missing = await post(
      `${svc()}/cases/${s['case']}/assessments`,
      { template: 'shelter-care-authorization', answers: PLACEHOLDER },
      422,
    );
    expect(missing.body.details[0]).toMatchObject({ message: 'Please attach the lease' });
    const [doc] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `WITH c AS (
           INSERT INTO documents.document_category (id, agency_id, key, label, retention_class, created_by, updated_by)
           VALUES (gen_random_uuid(), $1, 'syn-lease', 'SYN lease', 'case', $3, $3) RETURNING id)
         INSERT INTO documents.document (id, agency_id, category_id, subject_type, subject_id, title,
           content_type, object_key, source, created_by, updated_by)
         SELECT gen_random_uuid(), $1, c.id, 'casework.service-case', $2, 'SYN lease',
           'application/pdf', 'syn/' || gen_random_uuid(), 'uploaded', $3, $3 FROM c
         RETURNING id`,
      [t.agencyId, s['case'], t.users['caseworker']!.id],
    );
    await post(
      `${svc()}/cases/${s['case']}/assessments`,
      {
        template: 'shelter-care-authorization',
        answers: PLACEHOLDER,
        documentIds: ['00000000-0000-4000-8000-000000000201'],
      },
      422,
    );
    const done = await post(
      `${svc()}/cases/${s['case']}/assessments`,
      { template: 'shelter-care-authorization', answers: PLACEHOLDER, documentIds: [doc!.id] },
      201,
    );
    expect((await items()).find((i) => i.id === done.body.id)).toMatchObject({ documentIds: [doc!.id] });
  });

  it('CPS case: the same lifecycle — gating, completed on save, copy, legacy hidden (A-3, A-4, A-8, A-17)', async () => {
    const base = `/api/v1/investigation/cases/${s['cps']}`;
    const view = async () =>
      (
        await api()
          .get(base)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const v = await view();
    const catalogue = v.assessmentCatalogue as Template[];
    expect(catalogue.find((e) => e.template === 'bid-educational-placement')).toMatchObject({
      offered: false,
    });
    expect(catalogue.find((e) => e.template === 'dv-lethality-legacy')).toBeUndefined();
    expect(v.status).toBe('open');
    const survey = await post(
      `${base}/assessments`,
      { type: 'ready-by-21-exit-survey', answers: exitSurveyAnswers(s['child']!) },
      201,
    );
    expect(survey.body.status).toBe('completed');
    const copy = await post(`${base}/assessments/${survey.body.id}/copy`, {}, 201);
    const copied = ((await view()).assessments as Item[]).find((a) => a.id === copy.body.id)!;
    expect(copied).toMatchObject({ status: 'draft', copiedFrom: survey.body.id });
    expect(copied['answers']).not.toHaveProperty('caseworkerSignature');
    // Video 1 f0207 (CJAMS UPDATED BY): the grid names who last changed each assessment.
    expect(copied['updatedByName']).toEqual(expect.stringMatching(/\S/));
  });
});
