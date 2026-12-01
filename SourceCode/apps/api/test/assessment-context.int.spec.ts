import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 204 (A-15, A-16, B-16): the assessment pre-fill context of the service case and the CPS
 * case — head of household, worker and supervisor, each person's DOB, address, phone, program,
 * school and (only with `person.sensitive.read`) health and medications; on the service case the
 * permanency plan, custody and current placement. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
/** The case supervisor here does not hold the sensitive read: health must stay out for her. */
const SUPERVISOR_NO_HEALTH = ROLE_GRANTS['casesup']!.filter(([key]) => key !== 'person.sensitive.read');

describe.skipIf(!url)('Assessment pre-fill context', () => {
  let t: T;
  const s: Record<string, string> = {};
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const context = async (path: string, who: string, expected = 200) =>
    (
      await api()
        .get(`/api/v1/${path}/assessment-context`)
        .set(await as(who))
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected))
    ).body;
  const section = async (personId: string, key: string, body: object) =>
    api()
      .post(`/api/v1/persons/${personId}/sections/${key}`)
      .set(await as('caseworker'))
      .send(body)
      .expect(201);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: SUPERVISOR_NO_HEALTH,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        // Increment 222: the administrator records the staff phones.
        admin: [
          ['platform.session.read', 'read'],
          ['platform.org-unit.manage', 'use'],
        ],
      },
      {
        admin: ['admin'],
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        outsider: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Prefillfield');
    Object.assign(s, opened);
    const [inv] = await tenantQuery<{ id: string; report_id: string }>(
      t.pool,
      t.agencyId,
      'SELECT id, report_id FROM investigation.investigation WHERE report_id = (SELECT report_id FROM casework.service_case WHERE id = $1)',
      [s['caseId']],
    );
    s['investigation'] = inv!.id;
    // The head of household is chosen on the intake (increment 87); set here after the decision.
    await tenantQuery(
      t.pool,
      t.agencyId,
      'UPDATE intake.report_participant SET head_of_household = true WHERE report_id = $1 AND person_id = $2',
      [inv!.report_id, s['parent']],
    );
    await section(s['parent']!, 'addresses', {
      type: 'home',
      line1: '4 SYN Lane',
      city: 'SYN Town',
      state: 'MN',
      postalCode: '55101',
      knownDanger: 'no',
      isCurrent: true,
    });
    await section(s['parent']!, 'contacts', { type: 'mobile', value: '555-0142', preferred: true });
    await section(s['child']!, 'health', { type: 'medication', description: 'SYN inhaler' });
    await section(s['child']!, 'health', { type: 'allergy', description: 'SYN pollen' });
    await section(s['child']!, 'education', {
      school: 'SYN Elementary',
      grade: '2',
      enrolledOn: '2025-09-01',
      fromOn: '2025-09-01',
      level: 'grade-1',
      currentGrade: 'grade-2',
      enrollment: 'elementary',
      specialEducation: 'no',
    });
    // A placement with a provider (the provider product fills this read model).
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, address, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-204', 'SYN Resource Home Birch', 'foster-home', 'licensed', 2, '9 SYN Road, SYN Town', $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const providers = await api()
      .get('/api/v1/provider/providers')
      .set(await as('caseworker'))
      .expect(200);
    const provider = providers.body.find((p: { externalId: string }) => p.externalId === 'SYN-PRV-204').id;
    const removal = await approvedRemoval(api, as, s['caseId']!, s['child']!);
    await api()
      .post(`/api/v1/casework/removals/${removal}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: provider,
        setting: 'foster-family-relative',
        startAt: ago(2),
        location: 'in-state',
        justification: 'SYN: the relative home keeps the child with family.',
      })
      .expect(201);
    expect((await decide(api, as, 'casework.placement')).status).toBe(201);
    // An approved permanency plan (its own approval flow is covered by permanency.int.spec.ts).
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO casework.permanency_plan (id, agency_id, case_id, child_person_id, version_no, status, workflow_version,
         primary_goal, concurrent_goal, goal_set_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 1, 'approved', 1, 'reunification', 'adoption', $4, $5, $5)`,
      [t.agencyId, s['caseId'], s['child'], ago(1).slice(0, 10), t.users['caseworker']!.id],
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  const personOf = (v: { persons: { personId: string }[] }, id: string) =>
    v.persons.find((p) => p.personId === id) as Record<string, unknown>;

  it('the service case: head of household, staff, person pre-fill, permanency, custody and placement', async () => {
    const v = await context(`casework/cases/${s['caseId']}`, 'caseworker');
    expect(v).toMatchObject({
      recordType: 'casework.service-case',
      headOfHouseholdPersonId: s['parent'],
      worker: { id: t.users['caseworker']!.id, phone: null },
      supervisor: { id: t.users['supervisor']!.id },
      healthIncluded: true,
    });
    expect(personOf(v, s['parent']!)).toMatchObject({
      relationshipToHoh: 'Self',
      birthDate: '1990-04-04',
      address: { line1: '4 SYN Lane', city: 'SYN Town' },
      phone: { type: 'mobile', value: '555-0142' },
    });
    expect(personOf(v, s['child']!)).toMatchObject({
      birthDate: '2019-03-03',
      school: { name: 'SYN Elementary', grade: 'grade-2' },
      health: {
        summary: [{ type: 'allergy', description: 'SYN pollen' }],
        medications: [{ description: 'SYN inhaler', psychotropic: false }],
      },
      custody: 'agency',
      permanencyPlan: { primaryGoal: 'reunification', concurrentGoal: 'adoption' },
      placement: { resource: 'SYN Resource Home Birch', address: '9 SYN Road, SYN Town' },
    });
  });

  it('health stays out without person.sensitive.read; an unassigned worker is refused', async () => {
    const v = await context(`casework/cases/${s['caseId']}`, 'supervisor');
    expect(v.healthIncluded).toBe(false);
    expect(v.persons.every((p: { health: unknown }) => p.health === null)).toBe(true);
    expect(personOf(v, s['child']!)).toMatchObject({ school: { name: 'SYN Elementary' }, custody: 'agency' });
    await context(`casework/cases/${s['caseId']}`, 'outsider', 403);
    await context(`investigation/cases/${s['investigation']}`, 'outsider', 403);
  });

  it('the CPS case: the same context without care facts and without the maltreator role', async () => {
    const v = await context(`investigation/cases/${s['investigation']}`, 'caseworker');
    expect(v).toMatchObject({
      recordType: 'investigation.case',
      headOfHouseholdPersonId: s['parent'],
      worker: { id: t.users['caseworker']!.id },
      healthIncluded: true,
    });
    const parent = personOf(v, s['parent']!);
    expect(parent).toMatchObject({
      relationshipToHoh: 'Self',
      phone: { value: '555-0142' },
      placement: null,
    });
    expect(parent['roles']).not.toContain('alleged-maltreator');
    expect(personOf(v, s['child']!)).toMatchObject({
      roles: ['alleged-victim'],
      health: { medications: [{ description: 'SYN inhaler' }] },
      custody: null,
    });
  });

  it('increment 222: the worker and supervisor phones come from the user directory', async () => {
    const admin = await as('admin');
    const staff = (await api().get('/api/v1/users/staff').set(admin).expect(200)).body as {
      id: string;
      version: number;
    }[];
    const setPhone = async (who: string, body: object) => {
      const user = staff.find((u) => u.id === t.users[who]!.id)!;
      await api()
        .put(`/api/v1/users/${user.id}/phone`)
        .set({ ...admin, 'If-Match': String(user.version) })
        .send(body)
        .expect(200);
    };
    await setPhone('caseworker', { phone: '555-555-0105' });
    await setPhone('supervisor', { phone: '555-555-0104', phoneExtension: '12' });
    for (const path of [`casework/cases/${s['caseId']}`, `investigation/cases/${s['investigation']}`]) {
      const v = await context(path, 'caseworker');
      expect(v.worker).toMatchObject({ id: t.users['caseworker']!.id, phone: '555-555-0105' });
      if (v.supervisor) expect(v.supervisor.phone).toBe('555-555-0104');
    }
    const service = await context(`casework/cases/${s['caseId']}`, 'caseworker');
    expect(service.supervisor).toMatchObject({
      id: t.users['supervisor']!.id,
      phone: '555-555-0104',
    });
  });
});
