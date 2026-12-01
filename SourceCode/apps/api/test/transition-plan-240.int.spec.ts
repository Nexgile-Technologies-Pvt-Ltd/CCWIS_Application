import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approvedRemoval, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 240 (OOH-47, OOH-48, OOH-49; part B, B14): the youth transition plan of a youth aged 14
 * or over, from the Version Generation Filters to the supervisor's approval and Copy Version, with
 * the automatic fields read from the record and the fact source ticking the out-of-home checklist
 * and the case plan's Youth Transition Plan sub-tab. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
type Field = { field: string; status: string; text: string | null; sourceLabel: string };
type Version = {
  id: string;
  version: number;
  versionNo: number;
  status: string;
  statusLabel: string;
  rangeType: string;
  periodFrom: string;
  periodTo: string | null;
  sections: Record<string, Record<string, unknown>>;
  initial: Record<string, Record<string, unknown>>;
  automatic: Record<string, Field[]>;
  done: string[];
  documents: { documentId: string; subcategory: string; subcategoryLabel: string }[];
  checks: { key: string; met: boolean; detail: string }[];
  approval: { id: string; version: number } | null;
  submittedOn: string | null;
  approvedOn: string | null;
  supervisorName: string | null;
  copiedFromVersionNo: number | null;
  canCopy: boolean;
};

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const PAGES: Record<string, Record<string, unknown>> = {
  education: { goal: 'SYN finish high school.', moreSchool: 'yes', appliedFor: ['fafsa', 'etv'] },
  employment: { jobReadiness: 'no', vocational: 'no', experience: [{ employer: 'SYN Grocery' }] },
  financial: {
    bankName: 'SYN Credit Union',
    savingsGoal: 150000,
    savedAmount: 20000,
    budget: 'yes',
    creditReviewed: 'no',
  },
  'self-care': { lastAppointmentOn: '2026-10-01', prescriptions: 'typed by hand' },
  meeting: {
    youthSignedOriginal: false,
    youthSignature: PNG,
    youthSignedOn: '2026-11-01',
    caseworkerSignature: PNG,
    caseworkerSignedOn: '2026-11-01',
  },
};

describe.skipIf(!url)('Increment 240: the youth transition plan', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const view = async (who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/transition-plans`)
        .set(await as(who))
        .expect(200)
    ).body;
  const current = async (who = 'caseworker') => (await view(who)).versions[0] as Version;
  const auto = (v: Version, section: string, key: string) =>
    v.automatic[section]!.find((f) => f.field === key)!;
  const create = async (body: Record<string, unknown>, status: number) =>
    api()
      .post(`/api/v1/casework/cases/${s['case']}/transition-plans`)
      .set(await as('caseworker'))
      .send({ youthPersonId: s['child'], ...body })
      .expect(status);
  const save = async (id: string, section: string, answers: Record<string, unknown>, status = 200) => {
    const v = (await view()).versions.find((x: Version) => x.id === id) as Version;
    return api()
      .put(`/api/v1/casework/transition-plans/${id}/sections/${section}`)
      .set(await as('caseworker'))
      .set('If-Match', String(v.version))
      .send({ answers })
      .expect(status);
  };
  const setBirth = (days: number) =>
    tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE person.person SET birth_date = current_date - $2::int WHERE id = $1`,
      [s['child'], days],
    );
  const ytpItem = async () => {
    const summary = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/out-of-home/requirements`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    return summary.children[0].checklists.ongoing.find((i: { item: string }) => i.item === 'transition-plan');
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Larchsyn');
    Object.assign(s, { case: opened.caseId, child: opened.child });
    await setBirth(12 * 365);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO person.health_record (id, agency_id, person_id, type, description, provider, from_on,
         created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'condition', 'SYN seasonal asthma', null, current_date - 400, $3, $3),
              (gen_random_uuid(), $1, $2, 'provider', 'SYN Family Clinic', 'Dr SYN Primary', current_date - 300, $3, $3),
              (gen_random_uuid(), $1, $2, 'provider', 'SYN Dental Office', null, current_date - 200, $3, $3),
              (gen_random_uuid(), $1, $2, 'medication', 'SYN inhaler', 'Dr SYN Primary', current_date - 100, $3, $3)`,
      [t.agencyId, s['child'], t.users['caseworker']!.id],
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the list, the menu and the filters; a youth under 14 has no plan', async () => {
    const v = await view();
    expect(v.minAge).toBe(14);
    expect(v.rangeTypes.map((r: { label: string }) => r.label)).toEqual(['Period Range', 'Date Range']);
    expect(v.menu.map((m: { label: string }) => m.label)).toEqual([
      'SUMMARY',
      'EDUCATION',
      'EMPLOYMENT',
      'TRANSPORTATION',
      'DOCUMENTATION',
      'FINANCIAL EMPOWERMENT',
      'SAFE & STABLE Housing',
      'Community, Culture & Social Life',
      'SELF-CARE & HEALTH',
      'PERMANENT & SUPPORTIVE CONNECTIONS',
      'YTP MEETING',
    ]);
    expect(v.youths[0]).toMatchObject({ eligible: false, age: 11 });
    expect(v.versions).toEqual([]);
    expect((await create({ rangeType: 'date', startOn: '2026-11-01' }, 422)).body.details[0].code).toBe(
      'UNDER_AGE',
    );
  });

  it('+Youth Transition Plan: Period Range needs a removal; the version is a Draft with the automatic fields', async () => {
    await setBirth(15 * 365 + 40);
    expect((await create({ rangeType: 'period', timeFrame: '0-60-days' }, 422)).body.details[0].code).toBe(
      'NO_REMOVAL',
    );
    await approvedRemoval(api, as, s['case']!, s['child']!);
    expect((await create({ rangeType: 'period', timeFrame: 'not-a-frame' }, 422)).body.details[0].code).toBe(
      'UNKNOWN_TIME_FRAME',
    );
    const created = await create({ rangeType: 'period', timeFrame: '0-60-days' }, 201);
    expect(created.body).toMatchObject({ status: 'draft', versionNo: 1, rangeType: 'period' });
    s['plan'] = created.body.id;
    const v = await current();
    expect(v.statusLabel).toBe('Draft');
    expect(auto(v, 'summary', 'age')).toMatchObject({ status: 'ok', text: '15' });
    expect(auto(v, 'summary', 'birthDate').status).toBe('ok');
    expect(auto(v, 'summary', 'genderIdentity').sourceLabel).toMatch(/^Automatic: /);
    expect(auto(v, 'summary', 'timeFrame').text).toMatch(/^0–60 days: /);
    expect(auto(v, 'self-care', 'healthInformation').text).toBe('SYN seasonal asthma');
    expect(auto(v, 'self-care', 'primaryDoctor').text).toBe('SYN Family Clinic · Dr SYN Primary');
    expect(auto(v, 'self-care', 'otherProviders').text).toBe('SYN Dental Office');
    expect(auto(v, 'self-care', 'prescriptions').text).toBe('SYN inhaler · Dr SYN Primary');
    expect(auto(v, 'connections', 'permanencyPlan').status).toBe('empty');
    // The fixed grids start with one row per code value.
    expect((v.initial['documentation']!['documents'] as unknown[]).length).toBe(10);
    expect((v.initial['self-care']!['insurance'] as { kind: string }[]).map((r) => r.kind)).toEqual([
      'HEALTH',
      'VISION',
      'BEHAVIORAL HEALTH',
      'DENTAL',
    ]);
    expect(v.checks.find((c) => c.key === 'required-answered')?.met).toBe(false);
    // One version in progress per youth.
    await create({ rangeType: 'date', startOn: '2026-11-01' }, 422);
  });

  it('each page has its own Save with its own required answers and messages', async () => {
    const id = s['plan']!;
    const refused = await save(id, 'education', { gpa: '3.1' }, 422);
    expect(refused.body.details.map((d: { message: string }) => d.message)).toEqual([
      'Education Goal is required',
      'Attending More School After High School? is required',
    ]);
    const coverage = await save(
      id,
      'self-care',
      { lastAppointmentOn: '2026-10-01', insurance: [{ kind: 'VISION', continues: 'no' }] },
      422,
    );
    expect(coverage.body.details[0].message).toBe('Please Select Anticipated end date of coverage');
    const meeting = await save(id, 'meeting', { ...PAGES['meeting'], youthSignedOriginal: true }, 422);
    expect(meeting.body.details.map((d: { message: string }) => d.message)).toContain(
      'Please select Youth signed document',
    );
    for (const [section, answers] of Object.entries(PAGES)) await save(id, section, answers);
    await save(id, 'documentation', { documents: [{ document: 'Passport', storedAt: 'SYN lock box' }] });
    const v = await current();
    expect(v.done).toEqual(
      expect.arrayContaining(['education', 'employment', 'financial', 'self-care', 'meeting']),
    );
    // Automatic fields are never typed: the hand-typed prescriptions are dropped.
    expect(v.sections['self-care']!['prescriptions']).toBeUndefined();
    const docs = v.sections['documentation']!['documents'] as { document: string; storedAt?: string }[];
    expect(docs).toHaveLength(10);
    expect(docs.find((d) => d.document === 'Passport')?.storedAt).toBe('SYN lock box');
    // A stale If-Match is refused.
    await api()
      .put(`/api/v1/casework/transition-plans/${id}/sections/housing`)
      .set(await as('caseworker'))
      .set('If-Match', '0')
      .send({ answers: { goal: 'SYN' } })
      .expect(409);
  });

  it('the upload grid: a case document as the youth signed document', async () => {
    const [doc] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `WITH c AS (
           INSERT INTO documents.document_category (id, agency_id, key, label, retention_class, created_by, updated_by)
           VALUES (gen_random_uuid(), $1, 'syn-ytp', 'SYN YTP', 'case', $3, $3) RETURNING id)
         INSERT INTO documents.document (id, agency_id, category_id, subject_type, subject_id, title,
           content_type, object_key, source, created_by, updated_by)
         SELECT gen_random_uuid(), $1, c.id, 'casework.service-case', $2, 'SYN signed plan page',
           'application/pdf', 'syn/' || gen_random_uuid(), 'uploaded', $3, $3 FROM c
         RETURNING id`,
      [t.agencyId, s['case'], t.users['caseworker']!.id],
    );
    await api()
      .post(`/api/v1/casework/transition-plans/${s['plan']}/documents`)
      .set(await as('caseworker'))
      .send({ documentId: doc!.id, title: 'SYN youth signature', subcategory: 'not-a-subcategory' })
      .expect(422);
    await api()
      .post(`/api/v1/casework/transition-plans/${s['plan']}/documents`)
      .set(await as('caseworker'))
      .send({ documentId: doc!.id, title: 'SYN youth signature', subcategory: 'youth-signed' })
      .expect(201);
    await save(s['plan']!, 'meeting', {
      ...PAGES['meeting'],
      youthSignedOriginal: true,
      youthSignature: null,
    });
    const v = await current();
    expect(v.documents[0]).toMatchObject({ documentId: doc!.id, subcategoryLabel: 'Youth signed document' });
    expect(v.checks.every((c) => c.met)).toBe(true);
    s['doc'] = doc!.id;
  });

  it('Send For Approval: a chosen supervisor, Pending with a Submission Date; approved with an Approval Date', async () => {
    const send = (body: Record<string, unknown>) =>
      as('caseworker').then((h) =>
        api().post(`/api/v1/casework/transition-plans/${s['plan']}/transitions/submit`).set(h).send(body),
      );
    expect((await send({})).status).toBe(422);
    expect((await send({ supervisorId: t.users['caseworker']!.id })).status).toBe(422);
    expect((await send({ supervisorId: t.users['supervisor']!.id })).status).toBe(201);
    const v = await current();
    expect(v).toMatchObject({ status: 'submitted', statusLabel: 'Pending', approval: null });
    expect(v.submittedOn).toBeTruthy();
    expect(v.supervisorName).toBeTruthy();
    expect((await current('supervisor')).approval).toBeTruthy();
    await save(s['plan']!, 'housing', { goal: 'SYN' }, 422);
    expect((await ytpItem()).status).not.toBe('done');
    expect((await decide(api, as, 'casework.transition-plan')).status).toBe(201);
    const approved = await current();
    expect(approved).toMatchObject({ status: 'approved', statusLabel: 'Approved' });
    expect(approved.approvedOn).toBeTruthy();
    // 233 (and 244's rail, which reads it) and 239's Youth Transition Plan sub-tab pick it up.
    expect((await ytpItem()).status).toBe('done');
    const casePlan = await api()
      .post(`/api/v1/casework/cases/${s['case']}/case-plans`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], timeFrame: '0-60-days' })
      .expect(201);
    const plans = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/case-plans`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    const cp = plans.versions.find((x: { id: string }) => x.id === casePlan.body.id);
    expect(cp.sections['youth-transition-plan'][0]).toMatchObject({ status: 'ok' });
  });

  it('Copy Version: a new Draft with the user input and the automatic fields read again', async () => {
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE person.health_record SET to_on = current_date WHERE person_id = $1 AND type = 'condition'`,
      [s['child']],
    );
    const copy = await api()
      .post(`/api/v1/casework/transition-plans/${s['plan']}/copy`)
      .set(await as('caseworker'))
      .expect(201);
    expect(copy.body).toMatchObject({ status: 'draft', versionNo: 2, copiedFromId: s['plan'] });
    const v = await current();
    expect(v).toMatchObject({ copiedFromVersionNo: 1, canCopy: false });
    expect(v.sections['education']).toEqual(expect.objectContaining({ goal: 'SYN finish high school.' }));
    expect(v.documents.map((d) => d.documentId)).toEqual([s['doc']]);
    expect(auto(v, 'self-care', 'healthInformation').status).toBe('empty');
    // A second copy while one is in progress is refused.
    await api()
      .post(`/api/v1/casework/transition-plans/${s['plan']}/copy`)
      .set(await as('caseworker'))
      .expect(422);
    // The copy approved replaces the first: Historic.
    await api()
      .post(`/api/v1/casework/transition-plans/${copy.body.id}/transitions/submit`)
      .set(await as('caseworker'))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    expect((await decide(api, as, 'casework.transition-plan')).status).toBe(201);
    const versions = (await view()).versions as Version[];
    expect(versions.map((x) => [x.versionNo, x.statusLabel])).toEqual([
      [2, 'Approved'],
      [1, 'Historic'],
    ]);
  });

  it('only the case’s workers write; a stranger may not read', async () => {
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transition-plans`)
      .set(await as('intakeWorker'))
      .send({ youthPersonId: s['child'], rangeType: 'date', startOn: '2026-11-01' })
      .expect(403);
    await api()
      .get(`/api/v1/casework/cases/${s['case']}/transition-plans`)
      .set(await as('intakeWorker'))
      .expect(403);
  });
});
