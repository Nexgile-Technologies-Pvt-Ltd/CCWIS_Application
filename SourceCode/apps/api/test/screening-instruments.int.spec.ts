import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { caseView, openCase } from './oohc-flow.js';
import { exitSurveyAnswers, padsAnswers, qyitAnswers } from './screening-answers.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 206: the screening instruments through the increment 201 lifecycle — the Caregiver
 * Substance Use Screening and the Youth Trafficking Indicators Screen are submitted and approved on
 * the service case and the CPS case; the Transition to Adulthood Exit Survey is completed on save,
 * its jurisdiction checked against the agency's county units; the office list (owner decision Q2)
 * makes the screening required before a CPS case is completed. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = Record<string, unknown> & { id: string; status: string; result?: string | null };
type Check = { key: string; met: boolean; label: string };
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe.skipIf(!url)('screening instruments (increment 206)', { timeout: 240_000 }, () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const s: Record<string, string> = {};
  const post = async (path: string, body: object, expected: number, who = 'caseworker') =>
    api()
      .post(path)
      .set(await as(who))
      .send(body)
      .expect((r) => status(r, expected));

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
    const opened = await openCase(api, as, t.users, 'Screeningsyn');
    const [inv] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT i.id FROM investigation.investigation i JOIN casework.service_case c ON c.report_id = i.report_id
        WHERE c.id = $1`,
      [opened.caseId],
    );
    // A county with an office under it (the agency's organisation units).
    const [county] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `INSERT INTO platform.org_unit (id, agency_id, level, name, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'county', 'SYN County 206', $2, $2) RETURNING id`,
      [t.agencyId, t.users['adminOne']!.id],
    );
    const [office] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `INSERT INTO platform.org_unit (id, agency_id, parent_id, level, name, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'office', 'SYN Office 206', $3, $3) RETURNING id`,
      [t.agencyId, county!.id, t.users['adminOne']!.id],
    );
    Object.assign(s, {
      case: opened.caseId,
      child: opened.child,
      parent: opened.parent,
      cps: inv!.id,
      county: county!.id,
      office: office!.id,
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  const svc = '/api/v1/casework';
  const items = async () => (await caseView(api, as, s['case']!)).assessments.items as Item[];

  it('service case: the screening and the trafficking screen are submitted and approved', async () => {
    // Every Part I item is required (no answer for item 1).
    const { q1: _q1, ...noItem1 } = padsAnswers(s['parent']!);
    const missing = await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'pads', answers: noItem1 },
      422,
    );
    expect(missing.body.details.map((d: { message: string }) => d.message)).toContain(
      'Please answer question 1',
    );
    // A client who is not on the case is refused.
    await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'pads', answers: { ...padsAnswers(s['parent']!), clients: [{ person: s['office'] }] } },
      422,
    );
    for (const [template, answers] of [
      ['pads', padsAnswers(s['parent']!)],
      ['qyit', qyitAnswers(s['child']!)],
    ] as const) {
      const sent = await post(`${svc}/cases/${s['case']}/assessments`, { template, answers }, 201);
      expect(sent.body.status).toBe('submitted');
      await post(
        `${svc}/assessments/${sent.body.id}/review`,
        { status: 'accepted', signature: SIGNATURE },
        201,
        'supervisor',
      );
      expect((await items()).find((i) => i.id === sent.body.id)).toMatchObject({ status: 'approved' });
    }
  });

  it('service case: the exit survey is completed on save; the jurisdiction is one of the county units', async () => {
    const context = (
      await api()
        .get(`${svc}/cases/${s['case']}/assessment-context`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(context.jurisdictions).toEqual(
      expect.arrayContaining([{ id: s['county'], name: 'SYN County 206' }]),
    );
    expect(context.jurisdictions.map((j: { id: string }) => j.id)).not.toContain(s['office']);
    await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'ready-by-21-exit-survey', answers: exitSurveyAnswers(s['child']!, s['office']) },
      422,
    );
    // An eligible youth answers the questions.
    const eligible = await post(
      `${svc}/cases/${s['case']}/assessments`,
      {
        template: 'ready-by-21-exit-survey',
        answers: { ...exitSurveyAnswers(s['child']!, s['county']), eligible: 'yes' },
      },
      422,
    );
    expect(eligible.body.details.length).toBeGreaterThan(10);
    const done = await post(
      `${svc}/cases/${s['case']}/assessments`,
      { template: 'ready-by-21-exit-survey', answers: exitSurveyAnswers(s['child']!, s['county']) },
      201,
    );
    expect(done.body.status).toBe('completed');
    const inbox = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(JSON.stringify(inbox.body)).not.toContain(done.body.id);
  });

  it('CPS case: the office list requires the screening before completion; submitted, approved, completed survey', async () => {
    const base = `/api/v1/investigation/cases/${s['cps']}`;
    const view = async () =>
      (
        await api()
          .get(base)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const required = async () =>
      ((await view()).prerequisites as Check[]).find((p) => p.key === 'required-assessment:pads');
    // Empty by default: nothing is required.
    expect(await required()).toBeUndefined();
    await tenantQuery(
      t.pool,
      t.agencyId,
      'UPDATE investigation.investigation SET org_unit_id = $2 WHERE id = $1',
      [s['cps'], s['office']],
    );
    // The county is on the list: its office's cases need an approved screening.
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'assessment.substance-screen-offices',
      payload: {
        key: 'assessment.substance-screen-offices',
        version: 2,
        hitPolicy: 'COLLECT',
        inputs: ['office'],
        outputs: ['template'],
        rules: [{ id: 'syn-county', when: [{ eq: s['county'] }], then: { template: 'pads' } }],
      },
    });
    expect(await required()).toMatchObject({
      met: false,
      label: 'Approved Caregiver Substance Use Screening',
    });

    for (const [type, answers] of [
      ['pads', padsAnswers(s['parent']!)],
      ['qyit', qyitAnswers(s['child']!)],
    ] as const) {
      const sent = await post(`${base}/assessments`, { type, answers }, 201);
      expect(sent.body.status).toBe('submitted');
      await post(
        `${base}/assessments/${sent.body.id}/review`,
        { status: 'accepted', signature: SIGNATURE },
        201,
        'supervisor',
      );
      expect(((await view()).assessments as Item[]).find((a) => a.id === sent.body.id)).toMatchObject({
        status: 'approved',
      });
    }
    expect(await required()).toMatchObject({ met: true });

    const survey = await post(
      `${base}/assessments`,
      { type: 'ready-by-21-exit-survey', answers: exitSurveyAnswers(s['child']!, s['county']) },
      201,
    );
    expect(survey.body.status).toBe('completed');
  });
});
