import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ok } from './rfs-cjams-steps.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 115 (CJAMS person profile tabs Living Arrangement, Employment, Military, Life Skills and
 * NYTD): configured records filed against a person, checked by the form engine. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Person profile records', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = (await startTenant(
      { caseworker: ROLE_GRANTS['caseworker']! },
      { caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('files military, NYTD and living arrangement records; refuses bad answers and unknown kinds', async () => {
    const auth = await as('caseworker');
    const id = (
      await api()
        .post('/api/v1/persons')
        .set(auth)
        .send({ givenName: 'SYN Rowan', familyName: 'Recordfield', birthDate: '2007-03-03' })
        .expect(201)
    ).body.id as string;
    const add = async (kind: string, answers: object, expected: number) =>
      api().post(`/api/v1/persons/${id}/records/${kind}`).set(auth).send({ answers }).expect(ok(expected));

    await add('pets', { name: 'SYN' }, 422);
    await add('military', { branch: 'not-a-branch', serviceId: 'SYN-001' }, 422);
    await add('military', { serviceId: 'SYN-001' }, 422);
    await add(
      'military',
      { branch: 'army', serviceId: 'SYN-001', status: 'reserve', startOn: '2025-06-01' },
      201,
    );
    await add(
      'nytd',
      {
        surveyedOn: '2026-10-01',
        reportingStatus: 'participated',
        employedPartTime: 'yes',
        medicaid: 'dont-know',
      },
      201,
    );
    await add(
      'living-arrangement',
      { type: 'mothers-home', startOn: '2026-01-01', description: 'SYN with mother' },
      201,
    );

    const { kinds, items: records } = (await api().get(`/api/v1/persons/${id}/records`).set(auth).expect(200))
      .body;
    expect(kinds).toContainEqual(
      expect.objectContaining({ kind: 'military', form: 'person.military', label: 'Military service' }),
    );
    expect(records.map((r: { kind: string }) => r.kind)).toEqual(['military', 'nytd', 'living-arrangement']);
    expect(records[0].answers).toMatchObject({ branch: 'army', serviceId: 'SYN-001' });
  });
});
