import { ICPC_PLACEMENT_CHECK, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 65 (Q53-1): the agency decides which placements in another state need an approved ICPC
 * request. By default none outside adoption do; with relative foster homes added, the supervisor
 * cannot approve one in Wisconsin until the child's ICPC request is approved. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();

describe.skipIf(!url)('ICPC approval for placements in another state', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const cw = async () => as('caseworker');
  const decide = async (kind: string, decision: 'approve' | 'return', expected = 201) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'Synthetic review note' })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected));
  };
  const place = async (startDaysAgo: number) =>
    api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await cw())
      .send({
        providerId: s['provider'],
        setting: 'foster-family-relative',
        startAt: ago(startDaysAgo),
        location: 'out-of-state',
        jurisdiction: 'Wisconsin',
        justification: 'SYN: the relative home keeps the child with family.',
      })
      .expect(201);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-65', 'SYN Kin Home Birchwood', 'kin-home', 'licensed', 3, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await decide('investigation.case-request', 'approve');
    s['case'] = (
      await api()
        .get(inv)
        .set(await cw())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          removedAt: ago(10),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await decide('casework.removal', 'approve');
    s['provider'] = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await cw())
        .expect(200)
    ).body.find((p: { name: string }) => p.name === 'SYN Kin Home Birchwood').id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('by default an out-of-state relative placement needs no ICPC approval', async () => {
    await place(9);
    await decide('casework.placement', 'approve');
  });

  it('when the agency requires it, approval waits for the approved ICPC request', async () => {
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'casework.icpc-placement-check',
      payload: {
        ...ICPC_PLACEMENT_CHECK,
        version: ICPC_PLACEMENT_CHECK.version + 1,
        rules: [
          { id: 'relative', when: [{ eq: 'foster-family-relative' }], then: { requiresIcpc: true } },
          { id: 'other', when: [{ any: true }], then: { requiresIcpc: false } },
        ],
      },
    });
    // Increment 176: the current placement is exited before the next one (no overlap, FD 15 ¶196).
    const [current] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT id FROM casework.placement WHERE episode_id = $1 AND status = 'approved' AND end_at IS NULL`,
      [s['removal']],
    );
    await api()
      .post(`/api/v1/casework/placements/${current!.id}/transitions/request-exit`)
      .set(await cw())
      .send({ exitAt: ago(6), exitType: 'change-of-placement', exitReason: 'child-needs' })
      .expect(201);
    await decide('casework.placement-exit', 'approve');
    await place(5);
    const refused = await decide('casework.placement', 'approve', 422);
    expect(refused.body.message).toMatch(/approved ICPC request/);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO icpc.icpc_request (id, agency_id, case_id, child_person_id, batch_id, request_number, receiving_state,
         placement_type, status, workflow_version, decision_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, gen_random_uuid(), 'ICPC-26-00065', 'WI', 'relative', 'approved', 1,
         CURRENT_DATE, $4, $4)`,
      [t.agencyId, s['case'], s['child'], t.users['caseworker']!.id],
    );
    await decide('casework.placement', 'approve');
  });
});
