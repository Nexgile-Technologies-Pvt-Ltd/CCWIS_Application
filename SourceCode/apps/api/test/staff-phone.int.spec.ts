import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 222 (product owner Q12, 2026-11-04): the administrator records a user's optional work
 * phone and extension on the staff list; the format is checked, the change is audited and needs
 * the same permission as the home unit. Synthetic data only (555-01xx).
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];
interface Staff {
  id: string;
  version: number;
  phone: string | null;
  phoneExtension: string | null;
}

describe.skipIf(!url)('Staff phone', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const staffOf = async (userId: string): Promise<Staff> =>
    (
      await api()
        .get('/api/v1/users/staff')
        .set(await as('admin'))
        .expect(200)
    ).body.find((u: Staff) => u.id === userId);
  const put = async (who: string, userId: string, body: object, version?: number) =>
    api()
      .put(`/api/v1/users/${userId}/phone`)
      .set({ ...(await as(who)), ...(version === undefined ? {} : { 'If-Match': String(version) }) })
      .send(body);

  beforeAll(async () => {
    t = (await startTenant(
      { admin: ADMIN, caseworker: ROLE_GRANTS['caseworker']! },
      { admin: ['admin'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('sets, reads back and clears a phone with its extension; the change is audited', async () => {
    const worker = t.users['caseworker']!.id;
    const before = await staffOf(worker);
    expect(before).toMatchObject({ phone: null, phoneExtension: null });
    const saved = await put(
      'admin',
      worker,
      { phone: ' 555-555-0122 ', phoneExtension: '12' },
      before.version,
    );
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({
      phone: '555-555-0122',
      phoneExtension: '12',
      version: before.version + 1,
    });
    expect(await staffOf(worker)).toMatchObject({ phone: '555-555-0122', phoneExtension: '12' });
    const audited = await tenantQuery<{ after: Record<string, unknown> }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'authz.user-phone-set' AND entity_id = $1`,
      [worker],
    );
    expect(audited.map((a) => a.after)).toEqual([{ phone: '555-555-0122', phoneExtension: '12' }]);
    const cleared = await put('admin', worker, { phone: '', phoneExtension: '' }, before.version + 1);
    expect(cleared.status).toBe(200);
    expect(await staffOf(worker)).toMatchObject({ phone: null, phoneExtension: null });
  });

  it('refuses a malformed phone, an extension without a phone and a stale version', async () => {
    const worker = t.users['caseworker']!.id;
    const { version } = await staffOf(worker);
    const bad = await put('admin', worker, { phone: 'call the desk' }, version);
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.body)).toContain('Enter a phone number');
    expect(
      (await put('admin', worker, { phone: '555-555-0101', phoneExtension: 'x9' }, version)).status,
    ).toBe(422);
    expect((await put('admin', worker, { phone: null, phoneExtension: '9' }, version)).status).toBe(422);
    expect((await put('admin', worker, { phone: '555-555-0101' }, version + 5)).status).toBe(409);
    expect((await staffOf(worker)).phone).toBeNull();
  });

  it('needs the administrator permission', async () => {
    const admin = t.users['admin']!.id;
    expect((await put('caseworker', admin, { phone: '555-555-0101' })).status).toBe(403);
  });
});
