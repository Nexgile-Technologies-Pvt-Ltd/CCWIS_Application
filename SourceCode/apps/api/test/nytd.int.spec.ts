import { AFCARS_AGENCY, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 159 (NYTD, 45 CFR 1356.80–1356.86): the data lead generates the file for a report
 * period. The served population comes from independent living service records, the baseline and
 * follow-up cohorts from age, foster care and survey records; elements are mapped from the person
 * record; the compliance rules report element errors; the file exports as XML and goes through
 * approval. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Rec = {
  personId: string;
  recordNumber: string;
  populations: string[];
  elements: Record<string, string | null>;
  errors: { element: number; kind: string; message: string }[];
};

/** Every outcome answered, no children and no other insurance (so the conditionals are n/a). */
const FULL = {
  employedFullTime: 'no',
  employedPartTime: 'yes',
  jobTraining: 'no',
  socialSecurity: 'no',
  educationalAid: 'no',
  publicFinancialAssistance: 'no',
  publicFoodAssistance: 'yes',
  publicHousingAssistance: 'no',
  otherSupport: 'no',
  highestDegree: 'none',
  enrolled: 'yes',
  connectedAdult: 'yes',
  homeless: 'no',
  substanceReferral: 'no',
  incarcerated: 'no',
  children: 'no',
  marriedAtBirth: 'na',
  medicaid: 'yes',
  otherInsurance: 'no',
  insuranceMedical: 'na',
  insuranceMentalHealth: 'na',
  insurancePrescription: 'na',
};

describe.skipIf(!url)('NYTD file', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const y: Record<string, string> = {};

  const person = async (name: string, birthDate: string) => {
    const id = (
      await api()
        .post('/api/v1/persons')
        .set(await as('caseworker'))
        .send({ givenName: `SYN ${name}`, familyName: 'Transition', birthDate })
        .expect(201)
    ).body.id as string;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE person.person SET sex = 'f', races = '{black}', ethnicity = 'not-hispanic' WHERE id = $1`,
      [id],
    );
    return id;
  };
  const record = async (id: string, kind: string, answers: object, status = 201) =>
    api()
      .post(`/api/v1/persons/${id}/records/${kind}`)
      .set(await as('caseworker'))
      .send({ answers })
      .expect(status);
  /** An approved removal episode in care from the date (seeded: the removal flow is tested elsewhere). */
  const inCare = async (childId: string, since: string) => {
    const user = t.users['caseworker']!.id;
    const [c] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `INSERT INTO casework.service_case (id, agency_id, case_number, status, workflow_key, workflow_version,
         program_area, supervisor_id, opened_at, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SVC-SYN-' || substr(md5(random()::text), 1, 8), 'open', 'cps.service-case', 1,
         'child-protection', $2, now(), $2, $2) RETURNING id`,
      [t.agencyId, user],
    );
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO casework.removal_episode (id, agency_id, case_id, child_person_id, episode_no, status, workflow_version,
         removed_at, manner, reasons, caretaker_structure, legal_custody, circumstances, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 1, 'in-care', 1, $4, 'court-ordered', '{neglect}', 'single-female',
         'agency', 'SYN', $5, $5)`,
      [t.agencyId, c!.id, childId, `${since}T12:00:00Z`, user],
    );
  };
  const generate = async (periodStart: string, who = 'dataLead', status = 201) =>
    (
      await api()
        .post('/api/v1/reporting/nytd/runs')
        .set(await as(who))
        .send({ periodStart })
        .expect(status)
    ).body;
  const view = async (id: string) =>
    (
      await api()
        .get(`/api/v1/reporting/nytd/runs/${id}`)
        .set(await as('dataLead'))
        .expect(200)
    ).body as {
      status: string;
      records: Rec[];
      elementSummary: { element: number; applicable: number; inError: number }[];
      participation: {
        population: string;
        group: string;
        youth: number;
        participated: number;
        met: boolean;
      }[];
      availableActions: string[];
    };
  const of = (records: Rec[], id: string) => records.find((r) => r.personId === id)!;
  const kinds = (r: Rec, n: number) => r.errors.filter((e) => e.element === n).map((e) => e.kind);

  beforeAll(async () => {
    t = (await startTenant(
      {
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        qa: ROLE_GRANTS['qa']!,
        admin: ADMIN_GRANTS,
      },
      {
        caseworker: ['caseworker'],
        director: ['director'],
        dataLead: ['qa'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'reporting.afcars-agency',
      payload: {
        ...AFCARS_AGENCY,
        version: AFCARS_AGENCY.version + 1,
        rules: [
          { id: 'agency-code', when: [{ eq: 'agency-code' }], then: { value: '27' } },
          { id: 'local-agency', when: [{ eq: 'local-agency' }], then: { value: '27999' } },
        ],
      },
    });
    // Served: 16, not in care, two agency services in the period, one outside it, one from elsewhere.
    y['served'] = await person('Served', '2010-02-02');
    const service = (providedOn: string, category: string, source: string, extra = {}) =>
      record(y['served']!, 'nytd-service', { providedOn, category, source, ...extra });
    await service('2026-05-02', 'mentoring', 'agency-provided', { adjudicatedDelinquent: 'no' });
    await service('2026-06-01', 'academic-support', 'agency-paid');
    await service('2026-01-15', 'career-preparation', 'agency-paid');
    await service('2026-05-10', 'room-and-board', 'other');
    // Baseline: 17 on 10 June 2026 in care, surveyed 15 days later with every answer.
    y['baseline'] = await person('Baseline', '2009-06-10');
    await inCare(y['baseline'], '2025-01-01');
    await record(y['baseline'], 'nytd', {
      surveyedOn: '2026-06-25',
      reportingStatus: 'participated',
      ...FULL,
    });
    // Baseline, late: 17 on 1 May 2026 in care, surveyed 90 days later and some answers missing.
    y['late'] = await person('Late', '2009-05-01');
    await inCare(y['late'], '2025-01-01');
    await record(y['late'], 'nytd', {
      surveyedOn: '2026-07-30',
      reportingStatus: 'participated',
      homeless: 'no',
    });
    // 17 in the period but not in foster care and no services: in no population.
    y['outside'] = await person('Outside', '2009-06-15');
    // Follow-up: baseline in FY2023 (a cohort year), 19 on 1 June 2025, discharged.
    y['followup'] = await person('Followup', '2006-06-01');
    await record(y['followup'], 'nytd', {
      surveyedOn: '2023-06-20',
      reportingStatus: 'participated',
      ...FULL,
    });
    await record(y['followup'], 'nytd', {
      surveyedOn: '2025-07-01',
      reportingStatus: 'participated',
      ...FULL,
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('checks independent living service records with the form engine', async () => {
    await record(
      y['served']!,
      'nytd-service',
      { providedOn: '2026-05-02', category: 'not-a-service', source: 'agency-paid' },
      422,
    );
    await record(y['served']!, 'nytd-service', { category: 'mentoring', source: 'agency-paid' }, 422);
  });

  it('builds the period: populations by services and age, elements mapped, element errors', async () => {
    await generate('2026-04-01', 'caseworker', 403);
    const run = await generate('2026-04-01');
    expect(run).toMatchObject({
      recordCount: 3,
      populationCounts: { served: 1, baseline: 2, followup: 0 },
      dueOn: '2026-11-14',
      meetsStandard: false,
    });
    const v = await view(run.id);
    expect(v.records.map((r) => r.personId).sort()).toEqual([y['served'], y['baseline'], y['late']].sort());

    const served = of(v.records, y['served']!);
    expect(served.populations).toEqual(['served']);
    expect(served.recordNumber).toMatch(/^[0-9A-F]{20}$/);
    expect(served.elements).toMatchObject({
      '1': '27',
      '2': '202609',
      '4': '2010-02-02',
      '5': 'female',
      '8': 'yes',
      '10': 'no',
      '13': 'no',
      '14': 'no',
      '15': '27999',
      '16': 'no',
      '17': 'no',
      '21': 'yes',
      '23': 'no',
      '29': 'yes',
      '31': 'no',
    });
    expect(kinds(served, 18)).toEqual(['missing']);
    expect(kinds(served, 37)).toEqual([]);

    const baseline = of(v.records, y['baseline']!);
    expect(baseline.populations).toEqual(['baseline']);
    expect(baseline.elements).toMatchObject({
      '34': 'youth participated',
      '35': '2026-06-25',
      '36': 'yes',
      '38': 'yes',
      '43': 'yes',
      '46': 'none of the above',
      '53': 'not applicable',
      '56': 'not applicable',
    });
    expect(baseline.elements['14']).toBeUndefined();
    expect(baseline.errors).toEqual([]);

    const late = of(v.records, y['late']!);
    expect(kinds(late, 35)).toEqual(['inconsistent']);
    expect(kinds(late, 37)).toEqual(['missing']);
    expect(kinds(late, 49)).toEqual([]);

    expect(v.elementSummary.find((s) => s.element === 18)).toMatchObject({ applicable: 1, inError: 1 });
    expect(v.elementSummary.find((s) => s.element === 37)).toMatchObject({ applicable: 2, inError: 1 });
    expect(v.participation).toContainEqual(
      expect.objectContaining({
        population: 'baseline',
        group: 'in-care',
        youth: 2,
        participated: 2,
        met: true,
      }),
    );
  });

  it('selects the follow-up cohort at 19 after the baseline', async () => {
    const run = await generate('2025-04-01');
    expect(run.populationCounts).toEqual({ served: 0, baseline: 0, followup: 1 });
    const r = of((await view(run.id)).records, y['followup']!);
    expect(r.populations).toEqual(['followup']);
    expect(r.elements).toMatchObject({ '34': 'youth participated', '35': '2025-07-01', '36': 'no' });
    expect(r.errors).toEqual([]);
  });

  it('exports the XML file, supersedes on regeneration and goes through approval', async () => {
    const first = await generate('2026-04-01');
    const run = await generate('2026-04-01');
    expect((await view(first.id)).status).toBe('superseded');
    const file = (
      await api()
        .get(`/api/v1/reporting/nytd/runs/${run.id}/xml`)
        .set(await as('dataLead'))
        .expect(200)
    ).body;
    expect(file.fileName).toBe('NYTD_27_202609.xml');
    expect(file.recordsWithErrors).toBe(2);
    expect(file.xml).toContain('<nytd_file state="27" report_period="2026B"');
    expect(file.xml.match(/<record /g)).toHaveLength(3);
    expect(file.xml).toContain('<element number="29" cfr="1356.83(g)(29)" name="Mentoring">yes</element>');

    expect((await view(run.id)).availableActions).toContain('submit');
    await api()
      .post(`/api/v1/reporting/nytd/runs/${run.id}/transitions/submit`)
      .set(await as('dataLead'))
      .expect(201);
    await generate('2026-04-01', 'dataLead', 422);
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === 'reporting.nytd-run');
    expect(item).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'SYN review note' })
      .expect(201);
    expect((await view(run.id)).status).toBe('approved');
  });
});
