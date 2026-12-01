import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 71 (mn-wf-vendor-registration; FR7.89, FR8.21; D-4 to D-6): the finance worker registers
 * a vendor (the tax id stored encrypted, shown masked); duplicates by tax id are refused and by name
 * need a reason; the fiscal supervisor approves, which requests the statewide number; with the number
 * the vendor is active; the full tax id is revealed only with the permission, audited. Synthetic
 * tax ids.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Vendor register', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const register = async (body: Record<string, unknown>, expected = 201) =>
    api()
      .post('/api/v1/finance/vendors')
      .set(await as('finance'))
      .send({ tinType: 'ein', address: 'SYN 1 Main St, Demo County', ...body })
      .expect((r) => status(r, expected));

  beforeAll(async () => {
    t = (await startTenant(
      { finworker: ROLE_GRANTS['finworker']!, fiscalsup: ROLE_GRANTS['fiscalsup']! },
      { finance: ['finworker'], fiscal: ['fiscalsup'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('registers, approves and activates a vendor; the tax id stays encrypted and masked', async () => {
    const v = (await register({ legalName: 'SYN Learning Center, LLC', tin: '00-0000001' })).body;
    expect(v).toMatchObject({
      status: 'draft',
      tinMasked: '•••-••-0001',
      normalizedName: 'syn learning center',
    });
    expect(JSON.stringify(v)).not.toContain('000000001');
    const [stored] = await tenantQuery<{ tin_encrypted: string }>(
      t.pool,
      t.agencyId,
      'SELECT tin_encrypted FROM finance.vendor WHERE id = $1',
      [v.id],
    );
    expect(stored!.tin_encrypted).not.toContain('000000001');
    // FR7.89: the same tax id is refused; a similar name needs a reason.
    await register({ legalName: 'SYN Other Name', tin: '000000001' }, 422);
    await register({ legalName: 'SYN Learning Center Inc.', tin: '000000002' }, 409);
    await register({
      legalName: 'SYN Learning Center Inc.',
      tin: '000000002',
      duplicateReason: 'SYN: a separate company in another county',
    });

    await api()
      .post(`/api/v1/finance/vendors/${v.id}/transitions/submit`)
      .set(await as('finance'))
      .expect(201);
    const items = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('fiscal'))
        .expect(200)
    ).body.filter((a: { kind: string }) => a.kind === 'finance.vendor');
    await api()
      .post(`/api/v1/work/approvals/${items[0].id}/decide`)
      .set(await as('fiscal'))
      .set('If-Match', String(items[0].version))
      .send({ decision: 'approve' })
      .expect(201);
    const events = await tenantQuery<{ event_name: string }>(
      t.pool,
      t.agencyId,
      'SELECT event_name FROM audit.outbox_event WHERE aggregate_id = $1',
      [v.id],
    );
    expect(events.map((e) => e.event_name)).toContain('finance.Vendor.NumberRequested.v1');
    const active = (
      await api()
        .post(`/api/v1/finance/vendors/${v.id}/vendor-number`)
        .set(await as('finance'))
        .send({ vendorNumber: 'SYN-V-0001' })
        .expect(201)
    ).body;
    expect(active).toMatchObject({ status: 'active', vendorNumber: 'SYN-V-0001' });

    // D-6: only the reveal permission shows the full tax id.
    await api()
      .post(`/api/v1/finance/vendors/${v.id}/tin/reveal`)
      .set(await as('finance'))
      .expect(403);
    const revealed = (
      await api()
        .post(`/api/v1/finance/vendors/${v.id}/tin/reveal`)
        .set(await as('fiscal'))
        .expect(201)
    ).body;
    expect(revealed.tin).toBe('000000001');

    await api()
      .post(`/api/v1/finance/vendors/${v.id}/transitions/deactivate`)
      .set(await as('finance'))
      .send({})
      .expect(422);
    await api()
      .post(`/api/v1/finance/vendors/${v.id}/transitions/deactivate`)
      .set(await as('finance'))
      .send({ reason: 'SYN: contract ended' })
      .expect(201);
  });
});
