import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SIGNATURE } from './instrument-answers.js';
import { caseView, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increments 207 and 208: the Best Interest Determination for Educational Placement, the
 * Transportation Plan, the Life Skills Assessment and the Supervised Independent Living Arrangement
 * Application on the service case — each submitted and approved; the approved best interest
 * determination is recorded on the child's Education record and "remain" raises the transportation
 * plan follow-up. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = Record<string, unknown> & { id: string; template: string; status: string; form?: string };

const lifeSkills = () => {
  const out: Record<string, number> = {};
  for (const [domain, n] of [
    ['dailyLiving', 17],
    ['selfCare', 16],
    ['relationships', 17],
  ] as const)
    for (let i = 1; i <= n; i++) out[`${domain}${i}`] = (i % 5) + 1;
  return out;
};

describe.skipIf(!url)('increments 207 and 208 instruments on the service case', { timeout: 240_000 }, () => {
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
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
    Object.assign(s, await openCase(api, as, t.users, 'Instrumentstwo'));
    // The education instruments and life skills are offered to children in out-of-home care.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO person.program_assignment (id, agency_id, person_id, record_type, record_id, program_area,
         start_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'casework.service-case', $3, 'out-of-home', current_date - 1, $4, $4)`,
      [t.agencyId, s['child'], s['caseId'], t.users['caseworker']!.id],
    );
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
  const items = async () => (await caseView(api, as, s['caseId']!)).assessments.items as Item[];

  async function submitAndApprove(template: string, answers: object): Promise<Item> {
    const sent = await post(`/api/v1/casework/cases/${s['caseId']}/assessments`, { template, answers }, 201);
    expect(sent.body.status).toBe('submitted');
    await post(
      `/api/v1/casework/assessments/${sent.body.id}/review`,
      { status: 'accepted', signature: SIGNATURE },
      201,
      'supervisor',
    );
    return (await items()).find((i) => i.id === sent.body.id)!;
  }

  it('offers the four instruments with their forms; the application has its generic label', async () => {
    const view = await caseView(api, as, s['caseId']!);
    const templates = view.assessments.templates as { template: string; offered: boolean; form: string }[];
    const by = Object.fromEntries(templates.map((x) => [x.template, x]));
    expect(by['bid-educational-placement']).toMatchObject({
      offered: true,
      form: 'assessment.bid-educational-placement',
    });
    expect(by['transportation-plan-school-of-origin']).toMatchObject({
      offered: true,
      form: 'assessment.transportation-plan-school-of-origin',
    });
    expect(by['life-skills']).toMatchObject({ offered: true, form: 'assessment.life-skills' });
    expect(by['sila']).toMatchObject({ offered: true, form: 'assessment.sila' });
    const labels = await api()
      .get('/api/v1/config/code-tables/inhome-assessment-type/values')
      .set(await as('caseworker'))
      .expect(200);
    expect(JSON.stringify(labels.body)).toContain('Supervised Independent Living Arrangement Application');
  });

  it('best interest: approved "remain" is recorded on the Education record and raises the transportation plan', async () => {
    const answers = {
      students: [{ person: s['child'], stateStudentId: 'SYN-SSID-1', previousSchool: 'SYN Elementary' }],
      meetingOn: '2026-10-30',
      remainSocialEmotional: true,
      parentName: 'SYN Parent',
      parentRelationship: 'parent',
      participantRows: [{ first: 'SYN', last: 'Liaison', relationship: 'lea-representative' }],
      determination: 'remain',
      caseworkerSignature: SIGNATURE,
    };
    const refused = await post(
      `/api/v1/casework/cases/${s['caseId']}/assessments`,
      { template: 'bid-educational-placement', answers },
      422,
    );
    expect(JSON.stringify(refused.body.details)).toContain('originSchool');
    const item = await submitAndApprove('bid-educational-placement', {
      ...answers,
      originSchool: 'SYN Middle School',
    });
    expect(item.status).toBe('approved');
    const records = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT school, from_on::text AS from_on, best_interest FROM person.education_record
        WHERE person_id = $1 AND deleted_at IS NULL`,
      [s['child']],
    );
    expect(records).toHaveLength(1);
    const record = records[0] as { school: string; from_on: string; best_interest: unknown[] };
    expect(record).toMatchObject({ school: 'SYN Middle School', from_on: '2026-10-30' });
    expect(record.best_interest).toEqual([
      expect.objectContaining({
        determination: 'remain',
        meetingOn: '2026-10-30',
        placementInfo: 'Best interest determination approved; school: SYN Middle School',
      }),
    ]);
    const facts = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT payload FROM audit.outbox_event WHERE event_name = 'workflow.AssessmentFollowUp.Raised.v1'
        AND payload->>'assessmentId' = $1`,
      [item.id],
    );
    expect(facts.map((r) => (r as { payload: { followUp: string } }).payload.followUp)).toEqual([
      'transportation-plan-school-of-origin',
    ]);
  });

  it('best interest: a second determination ("transfer") is added to the same Education record', async () => {
    const item = await submitAndApprove('bid-educational-placement', {
      students: [{ person: s['child'] }],
      determination: 'transfer',
    });
    expect(item.status).toBe('approved');
    const records = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT best_interest FROM person.education_record WHERE person_id = $1 AND deleted_at IS NULL`,
      [s['child']],
    );
    expect(records).toHaveLength(1);
    const rows = (records[0] as { best_interest: { determination: string }[] }).best_interest;
    expect(rows.map((r) => r.determination)).toEqual(['remain', 'transfer']);
    const facts = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT 1 FROM audit.outbox_event WHERE payload->>'assessmentId' = $1`,
      [item.id],
    );
    expect(facts).toHaveLength(0);
  });

  it('transportation plan: submitted and approved', async () => {
    const item = await submitAndApprove('transportation-plan-school-of-origin', {
      students: [{ person: s['child'], schoolId: 'SYN-SCH-1' }],
      efforts: ['existing-routes'],
      leaDetermination: 'exists',
      transportationOption: 'The SYN route bus',
      implementOn: '2026-11-06',
      signers: [{ printedName: 'SYN Signer', title: 'Liaison', signedOn: '2026-11-02' }],
    });
    expect(item.status).toBe('approved');
  });

  it('life skills: every item is required with the domain message; submitted and approved', async () => {
    const answers = { youthRow: [{ person: s['child'] }], assessedOn: '2026-11-01', ...lifeSkills() };
    const refused = await post(
      `/api/v1/casework/cases/${s['caseId']}/assessments`,
      { template: 'life-skills', answers: { ...answers, selfCare4: null } },
      422,
    );
    expect(JSON.stringify(refused.body.details)).toContain(
      'Are the following statements like me in Self Care is required',
    );
    expect((await submitAndApprove('life-skills', answers)).status).toBe('approved');
  });

  it('independent living application: submitted and approved', async () => {
    const item = await submitAndApprove('sila', {
      applicantRow: [{ person: s['child'] }],
      cellPhone: '555-010-0000',
      educationStatus: 'full-time',
      degree: 'hs-ged',
      employmentStatus: 'part-time',
      hoursPerWeek: 20,
      arrangement: ['college-dorm'],
      contribution: ['work'],
      bankAccount: 'yes',
      accountTypes: ['checking', 'savings'],
      outstandingBills: 'not-sure',
      applicantSignature: SIGNATURE,
      applicantSignedOn: '2026-11-02',
    });
    expect(item.status).toBe('approved');
  });
});
