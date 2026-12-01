import { PROVIDER_INTERFACE_GRANTS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 67 (Q56-1, Q56-2, D-7): the provider interface's system identity creates and updates
 * provider records (type, licence status, capacity) by the provider product's id and sends
 * households, and can do nothing else. A kinship home is the provider product's kin attribute:
 * placement matching and AFCARS read it. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Provider interface', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  /** The upsert sends the provider's version, or 0 when the provider product creates it. */
  const sync = async (
    externalId: string,
    body: Record<string, unknown>,
    user = 'interface',
    expected = 200,
    version = 0,
  ) =>
    api()
      .put(`/api/v1/provider/providers/by-external-id/${externalId}`)
      .set({ ...(await as(user)), 'If-Match': String(version) })
      .send({ county: 'SYN County', capacity: 2, licenceStatus: 'licensed', ...body })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected));

  beforeAll(async () => {
    t = (await startTenant(
      { 'provider-interface': PROVIDER_INTERFACE_GRANTS, caseworker: ROLE_GRANTS['caseworker']! },
      { interface: ['provider-interface'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('creates and updates providers by the provider product id; only the interface may', async () => {
    const created = (await sync('SYN-PP-1', { name: 'SYN Kinship Home Juniper', type: 'kin-home' })).body;
    expect(created).toMatchObject({ created: true, type: 'kin-home', licenceStatus: 'licensed' });
    // Licensing (outside the product for the MVP) suspends the licence; capacity changes.
    const updated = (
      await sync(
        'SYN-PP-1',
        {
          name: 'SYN Kinship Home Juniper',
          type: 'kin-home',
          licenceStatus: 'suspended',
          capacity: 1,
        },
        'interface',
        200,
        created.version,
      )
    ).body;
    expect(updated).toMatchObject({
      id: created.id,
      created: false,
      licenceStatus: 'suspended',
      capacity: 1,
    });
    await sync('SYN-PP-2', { name: 'SYN Foster Home Larch', type: 'not-a-type' }, 'interface', 422);
    await sync('SYN-PP-2', { name: 'SYN Foster Home Larch', type: 'foster-home' }, 'caseworker', 403);
    // Increment 183 (FD 11 img37 Provider Address): the interface may send the address.
    await sync('SYN-PP-2', {
      name: 'SYN Foster Home Larch',
      type: 'foster-home',
      address: '3 SYN Larch Road, Synville, MN-55003',
    });
    const providers = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(providers.map((p: { name: string; kin: boolean }) => [p.name, p.kin])).toEqual([
      ['SYN Foster Home Larch', false],
      ['SYN Kinship Home Juniper', true],
    ]);
    expect(providers.map((p: { address: string | null }) => p.address)).toEqual([
      '3 SYN Larch Road, Synville, MN-55003',
      null,
    ]);
  });

  it('increment 132/142: If-Match on the upsert (0 to create) and the household; stale is a 409', async () => {
    const body = { name: 'SYN Foster Home Spruce', type: 'foster-home' };
    const created = (await sync('SYN-PP-3', body)).body;
    expect(created).toMatchObject({ created: true, version: 0 });
    const withVersion = async (path: string, v: number, send: object, expected: number) =>
      api()
        .put(`/api/v1/provider/providers/${path}`)
        .set({ ...(await as('interface')), 'If-Match': String(v) })
        .send(send)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected));
    const full = { county: 'SYN County', capacity: 3, licenceStatus: 'licensed', ...body };
    expect((await withVersion('by-external-id/SYN-PP-3', 1, full, 409)).body.code).toBe('VERSION_CONFLICT');
    expect((await withVersion('by-external-id/SYN-PP-3', 0, full, 200)).body.version).toBe(1);
    // Increment 142: a create sends If-Match 0 (there is nothing yet); any other version is a 409.
    const fir = { ...full, name: 'SYN Foster Home Fir' };
    expect((await withVersion('by-external-id/SYN-PP-4', 7, fir, 409)).body.code).toBe('VERSION_CONFLICT');
    expect((await withVersion('by-external-id/SYN-PP-4', 0, fir, 200)).body).toMatchObject({ created: true });
    const household = { maritalStatus: null, members: [] };
    await withVersion(`${created.id}/household`, 0, household, 409);
    await withVersion(`${created.id}/household`, 1, household, 200);
    // The household save moved the version on: the upsert based on 1 is now stale.
    await withVersion('by-external-id/SYN-PP-3', 1, full, 409);
  });

  it('the system identity holds only the interface permissions', async () => {
    for (const path of ['/api/v1/provider/providers', '/api/v1/casework/cases', '/api/v1/work/queue'])
      await api()
        .get(path)
        .set(await as('interface'))
        .expect(403);
  });
});
