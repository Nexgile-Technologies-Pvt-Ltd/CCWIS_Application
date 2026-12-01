import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 10 (data model §2.3): the person profile. Demographics with optimistic concurrency;
 * history sections with consistent home address and preferred contact; masked identifiers with an
 * audited reveal; health and income only with the sensitive permission. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Person profile', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  let id = '';
  const base = () => `/api/v1/persons/${id}`;
  const profile = async (who = 'caseworker') =>
    (
      await api()
        .get(`${base()}/profile`)
        .set(await as(who))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        // A role without the sensitive permission (intake has had it since Q10-1, increment 24).
        intake: ROLE_GRANTS['intake']!.filter(([key]) => key !== 'person.sensitive.read'),
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      { intakeWorker: ['intake'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
    id = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({
          givenName: 'Quinn',
          familyName: 'Profilefield',
          birthDate: '2012-05-05',
          phone: '555-0100',
          addressLine: '1 SYN Street',
          city: 'SYN City',
          county: 'Demo County',
        })
        .expect(201)
    ).body.id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('starts with the address and phone given at creation', async () => {
    const p = await profile();
    expect(p.sections.addresses.items).toMatchObject([{ type: 'home', line1: '1 SYN Street', toOn: null }]);
    expect(p.sections.contacts.items).toMatchObject([{ type: 'mobile', value: '555-0100', preferred: true }]);
  });

  it('updates demographics with the version and checks code values', async () => {
    const p = await profile();
    const body = {
      givenName: 'Quinn',
      familyName: 'Profilefield',
      birthDate: '2012-05-05',
      primaryLanguage: 'spanish',
      interpreterNeeded: true,
      races: ['white', 'asian'],
      ethnicity: 'hispanic',
    };
    await api()
      .put(base())
      .set(await as('caseworker'))
      .set('If-Match', String(p.version + 1))
      .send(body)
      .expect(409);
    const bad = await api()
      .put(base())
      .set(await as('caseworker'))
      .set('If-Match', String(p.version))
      .send({ ...body, races: ['martian'] })
      .expect(422);
    expect(bad.body.details[0].code).toBe('UNKNOWN_CODE');
    await api()
      .put(base())
      .set(await as('caseworker'))
      .set('If-Match', String(p.version))
      .send(body)
      .expect(200);
    expect(await profile()).toMatchObject({
      primaryLanguage: 'spanish',
      interpreterNeeded: true,
      ethnicity: 'hispanic',
    });
  });

  it('a new home address ends the previous one; one primary phone and one primary e-mail', async () => {
    await api()
      .post(`${base()}/sections/addresses`)
      .set(await as('caseworker'))
      .send({
        type: 'home',
        line1: '2 SYN Avenue',
        city: 'SYN Town',
        state: 'MN',
        postalCode: '55101',
        knownDanger: 'no',
        fromOn: '2026-09-01',
      })
      .expect(201);
    await api()
      .post(`${base()}/sections/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'email',
        emailType: 'personal',
        value: 'quinn@example.test',
        preferred: true,
        safeToContact: false,
      })
      .expect(201);
    const bad = await api()
      .post(`${base()}/sections/addresses`)
      .set(await as('caseworker'))
      .send({
        type: 'mailing',
        line1: '3 SYN Road',
        city: 'SYN Town',
        state: 'MN',
        postalCode: '55101',
        knownDanger: 'no',
        fromOn: '2026-09-01',
        toOn: '2026-08-01',
      })
      .expect(422);
    expect(bad.body.details[0].code).toBe('BEFORE_START');
    const p = await profile();
    const homes = p.sections.addresses.items.filter((a: { type: string }) => a.type === 'home');
    expect(homes.map((a: { line1: string; toOn: string | null }) => [a.line1, a.toOn])).toEqual([
      ['2 SYN Avenue', null],
      ['1 SYN Street', '2026-09-01'],
    ]);
    const preferred = p.sections.contacts.items.filter((c: { preferred: boolean }) => c.preferred);
    // Increment 149 (CJAMS two grids): the phone stays primary when an e-mail becomes primary.
    expect(preferred.map((c: { value: string }) => c.value).sort()).toEqual([
      '555-0100',
      'quinn@example.test',
    ]);
    const summary = (
      await api()
        .get(base())
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(summary.county).toBeNull();
  });

  it('identifiers are masked; the full value needs the sensitive permission and is audited', async () => {
    const item = (
      await api()
        .post(`${base()}/sections/identifiers`)
        .set(await as('intakeWorker'))
        .send({ type: 'medicaid', value: 'SYN00012345' })
        .expect(201)
    ).body.id as string;
    expect((await profile('intakeWorker')).sections.identifiers.items[0].value).toBe('•••• 2345');
    await api()
      .post(`${base()}/identifiers/${item}/reveal`)
      .set(await as('intakeWorker'))
      .expect(403);
    const shown = await api()
      .post(`${base()}/identifiers/${item}/reveal`)
      .set(await as('caseworker'))
      .expect(201);
    expect(shown.body.value).toBe('SYN00012345');
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action = 'person.identifier-revealed'`,
      [id],
    );
    expect(audit).toHaveLength(1);

    // Increment 128: an identifier that is a definite match (person.match-identifiers) finds the
    // person whatever the name; separators and case do not matter.
    const search = async (query: Record<string, string>) =>
      (
        await api()
          .get('/api/v1/persons/search')
          .query({ familyName: 'Zzzunrelated', ...query })
          .set(await as('caseworker'))
          .expect(200)
      ).body as { id: string; score: number; matchedOn?: string }[];
    const hit = (await search({ identifierType: 'medicaid', identifierValue: 'syn-0001 2345' })).find(
      (m) => m.id === id,
    );
    expect(hit).toMatchObject({ score: 100, matchedOn: 'medicaid' });
    // A type that is not a definite match (school ID) does not find by identifier.
    expect(
      (await search({ identifierType: 'school-id', identifierValue: 'SYN00012345' })).map((m) => m.id),
    ).not.toContain(id);
  });

  it('health and income: hidden and refused without the sensitive permission, audited when shown', async () => {
    await api()
      .post(`${base()}/sections/health`)
      .set(await as('intakeWorker'))
      .send({ type: 'condition', description: 'SYN asthma' })
      .expect(403);
    await api()
      .post(`${base()}/sections/health`)
      .set(await as('caseworker'))
      .send({ type: 'medication', description: 'SYN medication', psychotropic: true, fromOn: '2026-01-01' })
      .expect(201);
    await api()
      .post(`${base()}/sections/income`)
      .set(await as('caseworker'))
      .send({ source: 'employment', employer: 'SYN Employer', amountCents: 152000, frequency: 'monthly' })
      .expect(201);
    await api()
      .post(`${base()}/sections/education`)
      .set(await as('caseworker'))
      // Increment 155: the CJAMS required Education Details.
      .send({
        school: 'SYN Middle School',
        grade: '8',
        iep: true,
        enrolledOn: '2025-09-01',
        fromOn: '2025-09-01',
        level: 'grade-7',
        currentGrade: 'grade-8',
        enrollment: 'secondary',
        specialEducation: 'yes',
      })
      .expect(201);
    const hidden = await profile('intakeWorker');
    expect(hidden.canSeeSensitive).toBe(false);
    expect(hidden.sections.health).toEqual({ restricted: true, items: [] });
    expect(hidden.sections.education.items[0]).toMatchObject({ school: 'SYN Middle School', iep: true });
    const shown = await profile();
    expect(shown.sections.health.items[0]).toMatchObject({ psychotropic: true });
    expect(shown.sections.income.items[0]).toMatchObject({ amountCents: 152000, frequency: 'monthly' });
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action = 'person.sensitive-viewed'`,
      [id],
    );
    expect(audit.length).toBeGreaterThan(0);
  });

  it('removing an entry entered in error keeps it out of the profile', async () => {
    const p = await profile();
    const edu = p.sections.education.items[0].id as string;
    await api()
      .post(`${base()}/sections/education/${edu}/remove`)
      .set(await as('caseworker'))
      .send({ reason: 'SYN: wrong child' })
      .expect(201);
    expect((await profile()).sections.education.items).toEqual([]);
  });

  it('18 to 21 (CJAMS): the extended care conditions come from current education, employment and health', async () => {
    expect((await profile()).extendedCare).toBeNull(); // 14 years old: not shown.
    const youth = (
      await api()
        .post('/api/v1/persons')
        .set(await as('caseworker'))
        .send({ givenName: 'SYN', familyName: 'Youthfield', birthDate: '2007-03-01' })
        .expect(201)
    ).body.id as string;
    const add = async (section: string, body: object) =>
      api()
        .post(`/api/v1/persons/${youth}/sections/${section}`)
        .set(await as('caseworker'))
        .send(body)
        .expect(201);
    await add('education', {
      school: 'SYN High School',
      enrollment: 'secondary',
      fromOn: '2026-09-01',
      enrolledOn: '2026-09-01',
      level: 'grade-11',
      currentGrade: 'grade-12',
      specialEducation: 'no',
    });
    await add('income', {
      source: 'employment',
      employer: 'SYN Shop',
      amountCents: 90000,
      frequency: 'monthly',
      hoursPerMonth: 60,
    });
    const view = async (who = 'caseworker') =>
      (
        await api()
          .get(`/api/v1/persons/${youth}/profile`)
          .set(await as(who))
          .expect(200)
      ).body.extendedCare;
    let care = await view();
    const met = () =>
      care.conditions.filter((c: { met: boolean }) => c.met).map((c: { key: string }) => c.key);
    expect(care).toMatchObject({ fromAge: 18, toAge: 21, anyMet: true });
    expect(met()).toEqual(['secondary']);
    // 80 hours a month or more counts as employed.
    await add('income', {
      source: 'employment',
      employer: 'SYN Cafe',
      amountCents: 120000,
      frequency: 'monthly',
      hoursPerMonth: 85,
    });
    care = await view();
    expect(met()).toEqual(['secondary', 'employed-80']);
    expect(care.conditions.find((c: { key: string }) => c.key === 'employed-80').source).toContain(
      'SYN Cafe',
    );
    // Without the sensitive permission (health and employment), the tab is not shown.
    expect(await view('intakeWorker')).toBeNull();
  });
});
