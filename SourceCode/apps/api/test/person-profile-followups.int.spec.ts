import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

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

describe.skipIf(!url)('Person profile ICWA follow-ups (increment 179)', () => {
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

  it('increment 179: the ICWA follow-up questions (CJAMS Person Module r43–r47)', async () => {
    const rules = (
      await api()
        .get('/api/v1/person/profile-rules')
        .set(await as())
        .expect(200)
    ).body;
    expect(rules.followUps.icwaNotifiedOn).toEqual({
      parent: 'icwaLegalNotice',
      parentValue: 'yes',
      required: true,
    });
    const base = {
      ...ADULT,
      maritalStatus: null,
      priorAdoption: 'no',
      priorGuardianship: 'no',
      icwaInquiry: 'yes',
      icwaUnderDefinition: 'yes',
    };
    const child = { givenName: 'SYN Tali', familyName: 'Followcjams', birthDate: '2017-02-03' };
    const refused = await add({ ...child, profile: base }, 422);
    expect(refused.details.map((d: { field: string }) => d.field)).toEqual([
      'icwaMembership',
      'icwaTribeName',
      'icwaLegalNotice',
    ]);
    const noDate = await add(
      {
        ...child,
        profile: { ...base, icwaMembership: 'unknown', icwaTribeName: 'SYN Tribe A', icwaLegalNotice: 'yes' },
      },
      422,
    );
    expect(noDate.details.map((d: { field: string }) => d.field)).toEqual(['icwaNotifiedOn']);
    const created = await add({
      ...child,
      profile: {
        ...base,
        icwaMembership: 'unknown',
        icwaTribeName: 'SYN Tribe A',
        icwaLegalNotice: 'yes',
        icwaNotifiedOn: '2026-10-01',
      },
    });
    expect(await profile(created.id)).toMatchObject({
      icwaMembership: 'unknown',
      icwaTribeName: 'SYN Tribe A',
      icwaNotifiedOn: '2026-10-01',
    });
    // The inquiry answered No: its follow-ups are no longer asked and are cleared.
    await save(created.id, { ...child, ...base, icwaInquiry: 'no', icwaLegalNotice: 'yes' });
    expect(await profile(created.id)).toMatchObject({
      icwaMembership: null,
      icwaTribeName: null,
      icwaLegalNotice: 'yes',
      icwaNotifiedOn: '2026-10-01',
    });
  });
});
