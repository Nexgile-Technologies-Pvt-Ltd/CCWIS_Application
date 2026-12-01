import type request from 'supertest';
import { expect } from 'vitest';
import { tenantQuery, type TestTenant } from './support.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;
type Row = Record<string, unknown>;

/**
 * Increment 183 (FD 11 img37 "Placements & Living Arrangements"; row IVE-FC-52): the IV-E page lists
 * the placement with its provider id and address and "Is Living Arrangement same as Placement?", and
 * an approved living arrangement as a Living row with its own address. The determination's outcome
 * does not change: a living arrangement does not decide reimbursability.
 */
export async function ivePlacementStepChecks(o: {
  api: Api;
  as: As;
  removal: string;
  view: () => Promise<Row>;
  approve: (who: string, kind: string) => Promise<unknown>;
  t: Pick<TestTenant, 'pool' | 'agencyId'>;
}) {
  const { api, as } = o;
  const before = (await o.view())['inherited'] as { placements: Row[] };
  const placement = before.placements.find((p) => p['kind'] === 'placement')!;
  expect(placement).toMatchObject({ sameAsPlacement: true, providerNumber: expect.any(String) });
  await tenantQuery(o.t.pool, o.t.agencyId, 'UPDATE provider.provider_ref SET address = $2 WHERE id = $1', [
    placement['providerId'],
    '9 SYN Provider Way, Synville, MN-55001',
  ]);

  const startAt = new Date(Date.now() - 60_000).toISOString();
  const la = await api()
    .post(`/api/v1/casework/removals/${o.removal}/living-arrangements`)
    .set(await as('caseworker'))
    .send({
      type: 'respite',
      startAt,
      details: {
        address: {
          line1: '5 SYN Respite Lane',
          city: 'Synville',
          state: 'MN',
          county: 'Demo County',
          zip: '55002',
        },
      },
    })
    .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
  await o.approve('supervisor', 'casework.living-arrangement');

  const after = (await o.view())['inherited'] as { placements: Row[] };
  expect(after.placements.find((p) => p['kind'] === 'placement')).toMatchObject({
    sameAsPlacement: false,
    providerAddress: '9 SYN Provider Way, Synville, MN-55001',
  });
  expect(after.placements.find((p) => p['kind'] === 'living')).toMatchObject({
    setting: 'respite',
    sameAsPlacement: false,
    reimbursable: false,
    providerAddress: '5 SYN Respite Lane, Synville, MN-55002',
  });
  await api()
    .post(`/api/v1/casework/living-arrangements/${la.body.id}/end`)
    .set(await as('caseworker'))
    .send({ endAt: new Date(Date.now()).toISOString(), note: 'SYN: respite over.' })
    .expect(201);
}
