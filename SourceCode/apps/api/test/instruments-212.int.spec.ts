import { CANS_F, CANS_OHP, DV_LETHALITY, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { instrumentAnswers, SIGNATURE } from './instrument-answers.js';
import { caseView, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 212: the CANS out-of-home, CANS-F and domestic violence lethality forms on the service
 * case — each offered by its gating, validated by the server with the same engine, its result worked
 * out on submission (lethality High-Danger from the scoring tables; CANS actionable needs), and
 * approved by the supervisor on the record. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = Record<string, unknown> & { id: string; template: string; status: string; result: string | null };

describe.skipIf(!url)('increment 212 instruments on the service case', { timeout: 240_000 }, () => {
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
    const opened = await openCase(api, as, t.users, 'Instrumentsone');
    Object.assign(s, opened);
    // CANS out-of-home is offered to children in out-of-home care.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO person.program_assignment (id, agency_id, person_id, record_type, record_id, program_area,
         start_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'casework.service-case', $3, 'out-of-home', current_date - 1, $4, $4)`,
      [t.agencyId, opened.child, opened.caseId, t.users['caseworker']!.id],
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
  const people = () => ({ 'case.persons': s['parent']!, 'case.children': s['child']! });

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

  it('offers the three instruments by their gating; the legacy family functioning tool is not started', async () => {
    const templates = (await caseView(api, as, s['caseId']!)).assessments.templates as {
      template: string;
      offered: boolean;
      form: string;
    }[];
    const by = Object.fromEntries(templates.map((x) => [x.template, x]));
    expect(by['lap']).toMatchObject({ offered: true, form: 'dv.lethality-screen' });
    expect(by['cans-ohp']).toMatchObject({ offered: true, form: 'cans.out-of-home' });
    expect(by['cans-f']).toMatchObject({ form: 'cans.family' });
    const legacy = await post(
      `/api/v1/casework/cases/${s['caseId']}/assessments`,
      { template: 'ncfas', answers: {} },
      422,
    );
    expect(legacy.body.details[0]).toMatchObject({ code: 'LEGACY_TEMPLATE' });
  });

  it('lethality: a Yes on question 1 is High-Danger based on score; the comment rules are the server’s too', async () => {
    const answers = { ...instrumentAnswers(DV_LETHALITY, people()), q1: 'yes' };
    const refused = await post(
      `/api/v1/casework/cases/${s['caseId']}/assessments`,
      { template: 'lap', answers: { ...answers, checkOne: 'not-high-danger' } },
      422,
    );
    expect(JSON.stringify(refused.body.details)).toContain('checkOne');
    const item = await submitAndApprove('lap', answers);
    expect(item).toMatchObject({ status: 'approved', result: 'high-danger-score' });
  });

  it('CANS out-of-home: actionable needs as the result; a rating of 1 or more needs its comment', async () => {
    const base = instrumentAnswers(CANS_OHP, people());
    const missing = await post(
      `/api/v1/casework/cases/${s['caseId']}/assessments`,
      { template: 'cans-ohp', answers: { ...base, ldFamily: 2, ldFamilyComment: null } },
      422,
    );
    expect(JSON.stringify(missing.body.details)).toContain('ldFamilyComment');
    const item = await submitAndApprove('cans-ohp', { ...base, ldFamily: 2, beAnxiety: 3 });
    expect(item).toMatchObject({ status: 'approved', result: '2 actionable needs (1 immediate)' });
  });

  it('CANS-F: submitted with no caregiver to identify and approved', async () => {
    const answers = { ...instrumentAnswers(CANS_F, people()), noCaregiver: true, caregivers: [] };
    const item = await submitAndApprove('cans-f', answers);
    expect(item).toMatchObject({ status: 'approved', result: '0 actionable needs (0 immediate)' });
  });
});
