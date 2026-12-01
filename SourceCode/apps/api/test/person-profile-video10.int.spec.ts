import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Video 10 validation (spec C-2.3, C-2.4, C-2.9, C-2.11, C-2.12): the person profile's other gaps.
 * A second primary phone asks first and end-dates the old one; Military is for adults (the
 * `person-records.kinds` minAge); the third life skills outside type; NYTD surveys carry their wave;
 * a record is edited (the old one kept as replaced) and entered in error (kept as removed), both
 * audited. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Records = {
  kinds: { kind: string; minAge: number; allowed: boolean }[];
  items: {
    id: string;
    kind: string;
    version: number;
    answers: Record<string, unknown>;
    wave?: { key: string };
  }[];
};

describe.skipIf(!url)('Person profile gaps (video 10: C-2.3, C-2.4, C-2.9, C-2.11, C-2.12)', () => {
  let t: T;
  const as = async () => ({ Authorization: `Bearer ${await t.token(t.users['worker']!)}` });
  const api = () => request(t.app.getHttpServer());
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const newPerson = async (givenName: string, birthDate: string) =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as())
        .send({ givenName, familyName: 'Synprofile', birthDate })
        .expect(ok(201))
    ).body.id as string;
  const records = async (id: string) =>
    (
      await api()
        .get(`/api/v1/persons/${id}/records`)
        .set(await as())
        .expect(ok(200))
    ).body as Records;
  const addRecord = async (id: string, kind: string, answers: object, expected = 201) =>
    (
      await api()
        .post(`/api/v1/persons/${id}/records/${kind}`)
        .set(await as())
        .send({ answers })
        .expect(ok(expected))
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      { caseworker: ROLE_GRANTS['caseworker']! },
      { worker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('C-2.4: a second primary phone asks first, then end-dates the old primary', async () => {
    const id = await newPerson('SYN Phone', '1990-01-01');
    const auth = await as();
    const post = (body: object, expected: number) =>
      api().post(`/api/v1/persons/${id}/sections/contacts`).set(auth).send(body).expect(ok(expected));
    await post({ type: 'mobile', value: '555-0101', preferred: true, fromOn: '2026-01-01' }, 201);
    const asked = await post(
      { type: 'home-phone', value: '555-0102', preferred: true, fromOn: '2026-10-01' },
      422,
    );
    expect(asked.body.details[0]).toMatchObject({ field: 'preferred', code: 'REPLACE_PRIMARY' });
    expect(asked.body.message).toContain('555-0101');
    // An e-mail has its own primary: no question.
    await post({ type: 'email', emailType: 'personal', value: 'syn@example.test', preferred: true }, 201);
    await post(
      { type: 'home-phone', value: '555-0102', preferred: true, fromOn: '2026-10-01', replacePrimary: true },
      201,
    );
    const contacts = (await api().get(`/api/v1/persons/${id}/profile`).set(auth).expect(ok(200))).body
      .sections.contacts.items as { value: string; preferred: boolean; toOn: string | null }[];
    const by = (v: string) => contacts.find((c) => c.value === v)!;
    expect(by('555-0101')).toMatchObject({ preferred: false, toOn: '2026-10-01' });
    expect(by('555-0102')).toMatchObject({ preferred: true, toOn: null });
    expect(by('syn@example.test')).toMatchObject({ preferred: true });
    // A second primary e-mail asks too; confirmed, the old e-mail only stops being primary.
    await post({ type: 'email', emailType: 'work', value: 'syn2@example.test', preferred: true }, 422);
    await post(
      { type: 'email', emailType: 'work', value: 'syn2@example.test', preferred: true, replacePrimary: true },
      201,
    );
  });

  it('C-2.9: Military only for adults; C-2.11: the third life skills type', async () => {
    const child = await newPerson('SYN Child', '2015-05-05');
    const adult = await newPerson('SYN Adult', '1995-05-05');
    const military = { branch: 'army', serviceId: 'SYN-001', status: 'reserve', startOn: '2025-06-01' };
    const refused = await addRecord(child, 'military', military, 422);
    expect(JSON.stringify(refused)).toContain('AGE_LIMIT');
    expect((await records(child)).kinds.find((k) => k.kind === 'military')).toMatchObject({
      minAge: 18,
      allowed: false,
    });
    await addRecord(adult, 'military', military);
    expect((await records(adult)).kinds.find((k) => k.kind === 'military')?.allowed).toBe(true);
    await addRecord(child, 'life-skills', { assessedOn: '2026-10-01', type: 'agency-defined' });
    const types = (
      await api()
        .get('/api/v1/config/code-tables/life-skills-assessment-type/values')
        .set(await as())
        .expect(ok(200))
    ).body as { key: string }[];
    expect(types.map((v) => v.key)).toEqual(['casey', 'agency-defined', 'other']);
  });

  it('C-2.12: each NYTD survey carries its wave (17, 19, 21) from the age on the survey date', async () => {
    const youth = await newPerson('SYN Youth', '2005-01-15');
    for (const surveyedOn of ['2022-03-01', '2024-03-01', '2026-03-01'])
      await addRecord(youth, 'nytd', { surveyedOn, reportingStatus: 'participated' });
    const waves = (await records(youth)).items.filter((i) => i.kind === 'nytd').map((i) => i.wave?.key);
    expect(waves.sort()).toEqual(['age-17', 'age-19', 'age-21']);
  });

  it('C-2.3: a living arrangement is edited (the old kept) and entered in error (kept), audited', async () => {
    const id = await newPerson('SYN Home', '2012-02-02');
    const codes = (
      await api()
        .get('/api/v1/config/code-tables/person-living-arrangement/values')
        .set(await as())
        .expect(ok(200))
    ).body as { key: string }[];
    const la = { type: codes[0]!.key, startOn: '2026-09-01' };
    const { id: first } = await addRecord(id, 'living-arrangement', la);
    let item = (await records(id)).items.find((i) => i.id === first)!;
    // A stale version is refused.
    await api()
      .put(`/api/v1/persons/${id}/records/living-arrangement/${first}`)
      .set(await as())
      .set('If-Match', String(item.version + 5))
      .send({ answers: { ...la, startOn: '2026-09-02' } })
      .expect(ok(409));
    const { id: second } = (
      await api()
        .put(`/api/v1/persons/${id}/records/living-arrangement/${first}`)
        .set(await as())
        .set('If-Match', String(item.version))
        .send({ answers: { ...la, startOn: '2026-09-02' } })
        .expect(ok(200))
    ).body;
    let list = (await records(id)).items.filter((i) => i.kind === 'living-arrangement');
    expect(list.map((i) => i.id)).toEqual([second]);
    expect(list[0]!.answers['startOn']).toBe('2026-09-02');
    item = list[0]!;
    await api()
      .post(`/api/v1/persons/${id}/records/living-arrangement/${second}/remove`)
      .set(await as())
      .send({ reason: 'no' })
      .expect(ok(422));
    await api()
      .post(`/api/v1/persons/${id}/records/living-arrangement/${second}/remove`)
      .set(await as())
      .send({ reason: 'SYN: entered on the wrong person' })
      .expect(ok(201));
    list = (await records(id)).items.filter((i) => i.kind === 'living-arrangement');
    expect(list).toEqual([]);
    // Nothing deleted: both responses kept under their new subject types.
    const kept = await tenantQuery<{ subject_type: string }>(
      t.pool,
      t.agencyId,
      `SELECT subject_type FROM forms.form_response WHERE id = ANY($1::uuid[]) ORDER BY subject_type`,
      [[first, second]],
    );
    expect(kept.map((r) => r.subject_type)).toEqual(['person.record.removed', 'person.record.replaced']);
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action LIKE 'person.record-%' ORDER BY occurred_at`,
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'person.record-added',
      'person.record-updated',
      'person.record-removed',
    ]);
    // Removing it again: not found.
    await api()
      .post(`/api/v1/persons/${id}/records/living-arrangement/${second}/remove`)
      .set(await as())
      .send({ reason: 'SYN: again' })
      .expect(ok(404));
  });
});
