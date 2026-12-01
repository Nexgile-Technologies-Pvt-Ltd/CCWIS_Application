import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 262: the tenant branding setting. The administrator sets the agency's logo and alt
 * text; every signed-in user's session carries it; without a logo the header shows the agency name.
 * Synthetic data: a 1x1 PNG.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe.skipIf(!url)('Tenant branding', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const session = async (u: string) =>
    (
      await api()
        .get('/api/v1/platform/session')
        .set(await as(u))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: [
          ['platform.session.read', 'read'],
          ['platform.branding.manage', 'use'],
        ],
        worker: [['platform.session.read', 'read']],
      },
      { admin: ['admin'], worker: ['worker'] },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('starts with no logo: the alt text is the agency name', async () => {
    const s = await session('worker');
    expect(s.branding).toEqual({ logo: null, logoAlt: s.agencyName });
  });

  it('only a branding manager may change it', async () => {
    await api()
      .put('/api/v1/platform/branding')
      .set(await as('worker'))
      .send({ logo: PNG, logoAlt: 'SYN Agency' })
      .expect(403);
  });

  it('refuses what is not an image, and an image over 64 KB', async () => {
    const admin = await as('admin');
    for (const logo of [
      'data:text/html;base64,PGI+',
      'https://example.org/logo.png',
      'data:image/png;base64,***',
    ])
      await api().put('/api/v1/platform/branding').set(admin).send({ logo, logoAlt: 'SYN' }).expect(422);
    const big = `data:image/png;base64,${'A'.repeat(88_000)}`;
    await api().put('/api/v1/platform/branding').set(admin).send({ logo: big, logoAlt: 'SYN' }).expect(422);
  });

  it('sets the logo for every session and audits the change without the image', async () => {
    await api()
      .put('/api/v1/platform/branding')
      .set(await as('admin'))
      .send({ logo: PNG, logoAlt: 'SYN Department of Family Services' })
      .expect(200);
    expect((await session('worker')).branding).toEqual({
      logo: PNG,
      logoAlt: 'SYN Department of Family Services',
    });
    const [audit] = await tenantQuery<{ after: { logo: { type: string; length: number } } }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'platform.branding-changed' ORDER BY occurred_at DESC LIMIT 1`,
    );
    expect(audit?.after.logo).toEqual({ type: 'image/png', length: PNG.length });
  });

  it('removing the logo falls back to the agency name', async () => {
    await api()
      .put('/api/v1/platform/branding')
      .set(await as('admin'))
      .send({ logo: null, logoAlt: null })
      .expect(200);
    const s = await session('worker');
    expect(s.branding).toEqual({ logo: null, logoAlt: s.agencyName });
  });
});
