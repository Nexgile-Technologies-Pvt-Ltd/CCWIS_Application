import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 231 (OOH-D-32): the approval trail of one placement and one living arrangement, oldest
 * first (requested on and by, status, decided on and by, justification, reason), read only by a user
 * the service case's read rule lets in. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const JUSTIFICATION = 'SYN: the relative home keeps the child with family.';

describe.skipIf(!url)('Increment 231: approval trail of one record', () => {
  let t: T;
  const s: Record<string, string> = {};
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const trail = async (type: string, id: string, who: string, expected = 200) =>
    (
      await api()
        .get(`/api/v1/approvals/subjects/${type}/${id}/trail`)
        .set(await as(who))
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected))
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        outsider: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    Object.assign(s, await openCase(api, as, t.users, 'Trailfield'));
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-231', 'SYN Resource Home Aspen', 'foster-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const providers = await api()
      .get('/api/v1/provider/providers')
      .set(await as('caseworker'))
      .expect(200);
    s['provider'] = providers.body.find((p: { externalId: string }) => p.externalId === 'SYN-PRV-231').id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a placement: returned with a reason, sent again, approved; the trail shows both decisions', async () => {
    const removal = await approvedRemoval(api, as, s['caseId']!, s['child']!);
    const placement = (
      await api()
        .post(`/api/v1/casework/removals/${removal}/placements`)
        .set(await as('caseworker'))
        .send({
          providerId: s['provider'],
          setting: 'foster-family-relative',
          startAt: ago(2),
          location: 'in-state',
          justification: JUSTIFICATION,
        })
        .expect(201)
    ).body.id as string;
    // Waiting: one row, not decided yet.
    const waiting = await trail('casework.placement', placement, 'caseworker');
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({
      kind: 'casework.placement',
      status: 'pending',
      decidedAt: null,
      decidedByName: null,
      note: null,
    });
    expect(waiting[0].requestedByName).not.toBe('Unknown user');
    expect(waiting[0].justification).toBeTruthy();
    expect((await decide(api, as, 'casework.placement', 'return')).status).toBe(201);
    await api()
      .post(`/api/v1/casework/placements/${placement}/transitions/resubmit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.placement')).status).toBe(201);

    const rows = await trail('casework.placement', placement, 'supervisor');
    expect(rows.map((r: { status: string }) => r.status)).toEqual(['returned', 'approved']);
    for (const r of rows) {
      expect(r.title).toMatch(/^Placement · /);
      expect(r.note).toBe('Synthetic review note');
      expect(r.decidedByName).toBeTruthy();
      expect(r.decidedByName).not.toBe('Unknown user');
      expect(Date.parse(r.decidedAt)).toBeGreaterThanOrEqual(Date.parse(r.requestedAt));
    }
    expect(Date.parse(rows[0].requestedAt)).toBeLessThanOrEqual(Date.parse(rows[1].requestedAt));
    // The assigned worker reads it too.
    expect(await trail('casework.placement', placement, 'caseworker')).toHaveLength(2);
  });

  it('a living arrangement returned with a reason', async () => {
    const arrangement = (
      await api()
        .post(`/api/v1/casework/cases/${s['caseId']}/living-arrangements`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          type: 'fathers-home',
          // After the removal: an arrangement cannot start before it.
          startAt: ago(1),
          primaryCaregiverPersonId: s['parent'],
          details: { caregiver1: 'SYN Caregiver' },
        })
        .expect(201)
    ).body.id as string;
    expect((await decide(api, as, 'casework.living-arrangement', 'return')).status).toBe(201);
    const rows = await trail('casework.living-arrangement', arrangement, 'caseworker');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'casework.living-arrangement',
      status: 'returned',
      justification: 'fathers-home',
      note: 'Synthetic review note',
    });
    s['arrangement'] = arrangement;
  });

  it('refuses a user the case read rule keeps out, whether or not the record exists', async () => {
    const [placement] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      'SELECT id FROM casework.placement WHERE case_id = $1 LIMIT 1',
      [s['caseId']],
    );
    // No service case read permission at all (intake), and a caseworker not on this case.
    for (const who of ['intakeWorker', 'outsider']) {
      const refused = await trail('casework.placement', placement!.id, who, 403);
      expect(JSON.stringify(refused)).not.toContain('Synthetic review note');
      await trail('casework.living-arrangement', s['arrangement']!, who, 403);
    }
    // A record that does not exist is refused the same way (no existence oracle).
    await trail('casework.placement', '00000000-0000-4000-8000-000000000231', 'caseworker', 403);
    // A subject type nobody guards has no trail; a malformed one or id is a validation error.
    await trail('casework.service-plan', s['caseId']!, 'caseworker', 404);
    await trail('NotAType', s['caseId']!, 'caseworker', 422);
    await trail('casework.placement', 'SYN-not-a-uuid', 'caseworker', 400);
  });
});
