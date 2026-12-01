import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 149 (CJAMS person profile fidelity; video 1 f0012–f0019, f0030, f0087–f0091, f0113–f0118;
 * video 3 f0017–f0037, f0075–f0081): the whole profile when a person is added at intake, the
 * age-driven required and disabled questions, DOB required after save, the CJAMS lists, US citizen
 * filling the citizenship, SEN history, the address card, the e-mail type, the caregiver marital
 * status warning and the living arrangement caregivers. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const SAFETY = {
  'danger-to-self': { answer: 'no' },
  'mentally-impaired': { answer: 'no' },
  'danger-to-worker': { answer: 'unknown', reason: 'SYN not yet met' },
  'mental-illness-signs': { answer: 'no' },
};
const ADULT = {
  sex: 'f',
  races: ['white'],
  ethnicity: 'unknown',
  maritalStatus: 'single',
  workerSafety: SAFETY,
};

describe.skipIf(!url)('Person profile (CJAMS fidelity, increment 149)', () => {
  let t: T;
  const as = async (u = 'worker') => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const profile = async (id: string) =>
    (
      await api()
        .get(`/api/v1/persons/${id}/profile`)
        .set(await as())
        .expect(200)
    ).body;
  const add = async (body: object, expected = 201) =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as())
        .send(body)
        .expect(ok(expected))
    ).body;
  const save = async (id: string, body: object, expected = 200) => {
    const version = String((await profile(id)).version);
    const auth = await as();
    return api()
      .put(`/api/v1/persons/${id}/profile`)
      .set(auth)
      .set('If-Match', version)
      .send(body)
      .expect(ok(expected));
  };

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']!, caseworker: ROLE_GRANTS['caseworker']! },
      { worker: ['intake'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the profile rules: by age group and save mode', async () => {
    const r = (
      await api()
        .get('/api/v1/person/profile-rules')
        .set(await as())
        .expect(200)
    ).body;
    // Increment 173: the SEN checkbox's age limit in days (person.sen-settings).
    expect(r.thresholds).toEqual({ infantUnderMonths: 12, adultFromYears: 18, senEligibleUnderDays: 65 });
    expect(r.rules.add.child.priorAdoption).toEqual({ required: true, enabled: true, shown: true });
    expect(r.rules.add.adult.priorAdoption.required).toBe(false);
    expect(r.rules.add.adult.maritalStatus.required).toBe(true);
    expect(r.rules.add.child.maritalStatus.required).toBe(false);
    expect(r.rules.add.adult.birthDate.required).toBe(false);
    expect(r.rules.update.adult.birthDate.required).toBe(true);
    expect(r.rules.add.child.sexOffenderChecked.enabled).toBe(false);
    expect(r.rules.add.infant.safeHavenBaby.enabled).toBe(true);
    expect(r.rules.add.child.safeHavenBaby.enabled).toBe(false);
    expect(r.rules.add.adult.motherMarried.shown).toBe(false);
  });

  it('adds a person at intake with the whole profile; the required questions are checked first', async () => {
    const missing = await add(
      { givenName: 'SYN Ada', familyName: 'Profilecjams', birthDate: '1987-05-06', profile: {} },
      422,
    );
    const fields = missing.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(
      expect.arrayContaining(['sex', 'races', 'ethnicity', 'maritalStatus', 'workerSafety.danger-to-self']),
    );
    expect(fields).not.toContain('birthDate'); // DOB is required only once saved (video 1 f0087).
    // Nothing was created by the refused request.
    const [none] = await tenantQuery<{ n: string }>(
      t.pool,
      t.agencyId,
      `SELECT count(*) AS n FROM person.person WHERE family_name = 'Profilecjams'`,
    );
    expect(none?.n).toBe('0');

    const adult = await add({
      givenName: 'SYN Ada',
      familyName: 'Profilecjams',
      birthDate: '1987-05-06',
      profile: {
        ...ADULT,
        middleName: 'SYN Middle',
        namePrefix: 'ms',
        usCitizen: 'yes',
        citizenship: 'mexico',
        secondaryCitizenship: 'canada',
        nationality: 'american',
        sexOffenderChecked: true,
        judiciaryCaseSearch: true,
        safeHavenBaby: true,
        birthMatch: true,
        motherMarried: 'yes',
        physical: { heightFeet: 5, heightInches: 6, hairColor: 'brown', eyeColor: 'hazel', tattoo: 'SYN' },
      },
    });
    const p = await profile(adult.id);
    expect(p).toMatchObject({
      middleName: 'SYN Middle',
      namePrefix: 'ms',
      sex: 'f',
      ethnicity: 'unknown',
      maritalStatus: 'single',
      // US citizen fills Primary Citizenship Of (video 1 f0088).
      citizenship: 'usa',
      secondaryCitizenship: 'canada',
      nationality: 'american',
      sexOffenderChecked: true,
      judiciaryCaseSearch: true,
      birthMatch: true,
      // Infant only, and a question for a child only: kept at their stored values for an adult.
      safeHavenBaby: false,
      motherMarried: null,
      physical: { heightFeet: 5, heightInches: 6, hairColor: 'brown', eyeColor: 'hazel', tattoo: 'SYN' },
    });
    const answers = p.sections.safety.items.map((s: { question: string; answer: string }) => [
      s.question,
      s.answer,
    ]);
    expect(answers).toHaveLength(4);
    expect(answers).toContainEqual(['danger-to-worker', 'unknown']);
    // The intake form sends the date of birth inside the profile: a near duplicate still needs a reason.
    const again = await add(
      { givenName: 'SYN Ada', familyName: 'Profilecjams', profile: { ...ADULT, birthDate: '1987-05-06' } },
      409,
    );
    expect(again.details[0]).toMatchObject({ field: 'duplicateReason', code: 'POSSIBLE_DUPLICATE' });
  });

  it('a child: adoption, guardianship and ICWA required; mother married kept; SEN for an infant only', async () => {
    const child = { givenName: 'SYN Eli', familyName: 'Childcjams', birthDate: '2018-05-12' };
    const refused = await add({ ...child, profile: { ...ADULT, maritalStatus: null } }, 422);
    expect(refused.details.map((d: { field: string }) => d.field)).toEqual([
      'priorAdoption',
      'priorGuardianship',
      'icwaInquiry',
      'icwaUnderDefinition',
    ]);
    const childProfile = {
      ...ADULT,
      maritalStatus: null,
      sex: 'm',
      priorAdoption: 'abandoned',
      priorGuardianship: 'no',
      icwaInquiry: 'no',
      icwaUnderDefinition: 'unknown',
      motherMarried: 'unable-to-determine',
      sexOffenderChecked: true,
      substanceExposedNewborn: true,
    };
    const created = await add({ ...child, profile: childProfile });
    expect(await profile(created.id)).toMatchObject({
      priorAdoption: 'abandoned',
      motherMarried: 'unable-to-determine',
      sexOffenderChecked: false,
      substanceExposedNewborn: false,
      senHistory: [],
    });
    // Increment 173 (CJAMS SEN document): under 65 days old, with the substance class.
    const daysOld = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const tooOld = await add(
      {
        givenName: 'SYN Ivo',
        familyName: 'Olderinfantcjams',
        birthDate: daysOld(70),
        profile: { ...childProfile, senSubstanceClass: 'syn-substance-class-a' },
      },
      422,
    );
    expect(tooOld.details.map((d: { field: string }) => d.field)).toEqual(['substanceExposedNewborn']);
    const noClass = await add(
      { givenName: 'SYN Ivy', familyName: 'Infantcjams', birthDate: daysOld(60), profile: childProfile },
      422,
    );
    expect(noClass.details.map((d: { field: string }) => d.field)).toEqual(['senSubstanceClass']);
    const infant = await add({
      givenName: 'SYN Ivy',
      familyName: 'Infantcjams',
      birthDate: daysOld(60),
      profile: { ...childProfile, safeHavenBaby: true, senSubstanceClass: 'syn-substance-class-a' },
    });
    const ip = await profile(infant.id);
    expect(ip).toMatchObject({
      substanceExposedNewborn: true,
      safeHavenBaby: true,
      senSubstanceClass: 'syn-substance-class-a',
      senStatus: { status: 'active' },
    });
    expect(ip.senHistory).toHaveLength(1);
    expect(ip.senHistory[0]).toMatchObject({ value: true });
    // Historic once 90 days have passed since the flag was added.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE person.person SET sen_history = jsonb_build_array(jsonb_build_object('value', true, 'on', (current_date - 91)::text, 'by', 'SYN')) WHERE id = $1`,
      [infant.id],
    );
    expect((await profile(infant.id)).senStatus).toMatchObject({ status: 'historic' });
  });

  it('saving again: DOB required, If-Match, retired values kept until changed', async () => {
    const id = (await add({ givenName: 'SYN Uma', familyName: 'Legacycjams' })).id as string;
    // A person recorded before increment 149 with the retired "Unknown" sex and ethnicity.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE person.person SET sex = 'u', ethnicity = 'unable-to-determine', races = '{white}' WHERE id = $1`,
      [id],
    );
    expect(await profile(id)).toMatchObject({ sex: 'u', ethnicity: 'unable-to-determine' });
    const body = {
      givenName: 'SYN Uma',
      familyName: 'Legacycjams',
      sex: 'u',
      races: ['white'],
      ethnicity: 'unable-to-determine',
      maritalStatus: 'married',
      workerSafety: SAFETY,
    };
    const noDob = (await save(id, body, 422)).body;
    expect(noDob.details.map((d: { field: string }) => d.field)).toEqual(['birthDate']);
    await save(id, { ...body, birthDate: '1990-02-02' }, 200);
    // A changed value must come from the list.
    const changed = (await save(id, { ...body, birthDate: '1990-02-02', sex: 'x' }, 422)).body;
    expect(changed.details[0]).toMatchObject({ field: 'sex', code: 'UNKNOWN_CODE' });
    await save(id, { ...body, birthDate: '1990-02-02', sex: 'transgender-female' }, 200);
    await api()
      .put(`/api/v1/persons/${id}/profile`)
      .set(await as())
      .set('If-Match', '1')
      .send(body)
      .expect(409);

    // The retired label stays readable.
    const [src] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT source_version_id AS id FROM config.code_value WHERE table_key = 'sex' LIMIT 1`,
    );
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO config.code_value (id, agency_id, table_key, value_key, label, effective_from,
         effective_to, source_version_id, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'sex', 'u', 'Unknown', '2020-01-01', '2021-01-01', $2,
         $3, $3)`,
      [t.agencyId, src!.id, t.users['worker']!.id],
    );
    const retired = await api()
      .get('/api/v1/config/code-tables/sex/retired')
      .set(await as())
      .expect(200);
    expect(retired.body).toEqual([{ key: 'u', label: 'Unknown' }]);
  });

  it('address card, current address, e-mail type and the caregiver warning', async () => {
    const id = (await add({ givenName: 'SYN Cara', familyName: 'Addresscjams' })).id as string;
    const base = `/api/v1/persons/${id}`;
    const post = async (section: string, body: object, expected: number) =>
      api()
        .post(`${base}/sections/${section}`)
        .set(await as())
        .send(body)
        .expect(ok(expected));
    const address = { type: 'permanent-home', line1: '1 SYN Lane', city: 'SYN City' };
    const refused = (await post('addresses', address, 422)).body;
    expect(refused.details.map((d: { field: string }) => d.field).sort()).toEqual([
      'knownDanger',
      'postalCode',
      'state',
    ]);
    const full = {
      ...address,
      state: 'MN',
      postalCode: '55101',
      county: 'ramsey',
      knownDanger: 'no',
      householdMember: true,
      approximateDuration: 'SYN about two years',
    };
    const first = (await post('addresses', full, 201)).body.id as string;
    const second = (
      await post('addresses', { ...full, type: 'mailing', line1: '2 SYN Box', isCurrent: true }, 201)
    ).body.id as string;
    const current = async () =>
      (await profile(id)).sections.addresses.items
        .filter((a: { isCurrent: boolean }) => a.isCurrent)
        .map((a: { id: string }) => a.id);
    expect(await current()).toEqual([second]);
    await api()
      .post(`${base}/addresses/${first}/current`)
      .set(await as())
      .expect(201);
    expect(await current()).toEqual([first]);
    expect((await profile(id)).sections.addresses.items[0]).toMatchObject({
      knownDanger: 'no',
      householdMember: true,
      approximateDuration: 'SYN about two years',
    });

    const email = (await post('contacts', { type: 'email', value: 'cara@example.test' }, 422)).body;
    expect(email.details[0]).toMatchObject({ field: 'emailType', code: 'REQUIRED' });
    await post('contacts', { type: 'email', emailType: 'work', value: 'cara@example.test' }, 201);

    // Caregiver without a marital status: the relationship is saved with the CJAMS warning.
    const child = (await add({ givenName: 'SYN Kit', familyName: 'Addresscjams', birthDate: '2016-01-01' }))
      .id as string;
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as())
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    for (const [personId, roles] of [
      [child, ['alleged-victim']],
      [id, ['alleged-maltreator']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as())
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    const rel = await api()
      .post(`/api/v1/intake/reports/${report}/relationships`)
      .set(await as())
      .send({ personAId: id, personBId: child, type: 'parent', isCaregiver: true })
      .expect(201);
    expect(rel.body.warnings).toEqual([
      'Please enter the marital status (mandatory) for the caregiver in the person profile.',
    ]);
    const plain = await api()
      .post(`/api/v1/intake/reports/${report}/relationships`)
      .set(await as())
      .send({ personAId: id, personBId: child, type: 'parent', isCaregiver: false })
      .expect(201);
    expect(plain.body.warnings).toEqual([]);

    // Living arrangement: the caregivers are people related to the child.
    const records = (
      await api()
        .get(`/api/v1/persons/${child}/records`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(records.relatedPersons).toEqual([{ key: id, label: 'SYN Cara Addresscjams' }]);
    const arrangement = (primaryCaregiver: string, expected: number) =>
      as('caseworker').then((h) =>
        api()
          .post(`/api/v1/persons/${child}/records/living-arrangement`)
          .set(h)
          .send({ answers: { type: 'mothers-home', startOn: '2026-01-01', primaryCaregiver } })
          .expect(ok(expected)),
      );
    await arrangement(child, 422);
    await arrangement(id, 201);
  });
});
