import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Address lookup (client request 2026-11): any signed-in user may ask; with no provider key the
 * lookup answers that it is off (the forms then show no search box) and calls no provider.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Address lookup', () => {
  let t: T;
  beforeAll(async () => {
    t = (await startTenant(
      { worker: [['platform.session.read', 'read']] },
      { worker: ['worker'] },
      { config: { GEOAPIFY_API_KEY: '' } },
    )) as T;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('is off without a key; a session is needed', async () => {
    const api = () => request(t.app.getHttpServer());
    await api().get('/api/v1/platform/address-lookup?text=123%20Main').expect(401);
    const res = await api()
      .get('/api/v1/platform/address-lookup?text=123%20Main')
      .set({ Authorization: `Bearer ${await t.token(t.users['worker']!)}` })
      .expect(200);
    expect(res.body).toEqual({ enabled: false, suggestions: [] });
  });
});
