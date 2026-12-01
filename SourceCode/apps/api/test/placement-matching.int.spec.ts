import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 23 (MN RFP `mn-wf-placement-match`, FR4.63, FR4.158): the needs profile, providers
 * ranked relatives first with free capacity, a full home refused, an ineligible provider only with
 * an exception reason the supervisor sees, and capacity checked again at approval. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

describe.skipIf(!url)('Placement matching', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const id: Record<string, string> = {};
  const pending = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    return item;
  };
  const decide = async (kind: string, status: number) => {
    const item = await pending(kind);
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(status);
  };
  const place = async (provider: string, hoursAgo: number, status: number, extra: object = {}) =>
    api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: id[provider],
        setting: provider === 'Elm' ? 'foster-family-relative' : 'foster-family-non-relative',
        startAt: ago(hoursAgo),
        justification: 'SYN: the most family-like home with a place today.',
        ...extra,
      })
      .expect(status);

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
      },
      { productDefaults: true },
    )) as T;
    for (const [ext, name, type, licence, capacity] of [
      ['SYN-PRV-M1', 'SYN Kinship Home Elm', 'kin-home', 'provisional', 1],
      ['SYN-PRV-M2', 'SYN Foster Home Pine', 'foster-home', 'licensed', 1],
      ['SYN-PRV-M3', 'SYN Foster Home Oak', 'foster-home', 'provisional', 2],
      ['SYN-PRV-M4', 'SYN Foster Home Full', 'foster-home', 'licensed', 0],
      ['SYN-PRV-M5', 'SYN Foster Home Closed', 'foster-home', 'suspended', 3],
    ] as const)
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $7)`,
        [t.agencyId, ext, name, type, licence, capacity, t.users['supervisor']!.id],
      );
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    const cw = await as('caseworker');
    await api().post(`${inv}/transitions/accept`).set(cw).expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(cw)
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await decide('investigation.case-request', 201);
    s['case'] = (await api().get(inv).set(cw).expect(200)).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(cw)
        .send({
          childPersonId: opened.child,
          removedAt: ago(48),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api().post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`).set(cw).expect(201);
    await decide('casework.removal', 201);
    for (const p of (await api().get('/api/v1/provider/providers').set(cw).expect(200)).body as {
      id: string;
      name: string;
    }[])
      id[p.name.split(' ').pop()!] = p.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('records the needs and ranks providers: eligible relatives first, then by free places', async () => {
    const matches = async () =>
      (
        await api()
          .get(`/api/v1/casework/removals/${s['removal']}/placement-matches`)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    // The needs PUT checks the removal's version, which the matches view carries.
    const before = (await matches()).version as number;
    await api()
      .put(`/api/v1/casework/removals/${s['removal']}/needs`)
      .set(await as('caseworker'))
      .set('If-Match', String(before))
      .send({ answers: { siblingsTogether: true, school: 'SYN Elementary', language: 'English' } })
      .expect(200);
    const body = await matches();
    expect(body.needs).toMatchObject({ school: 'SYN Elementary' });
    const names = body.matches.map((m: { name: string }) => m.name.split(' ').pop());
    expect(names).toEqual(['Elm', 'Pine', 'Oak', 'Closed', 'Full']);
    const oak = body.matches.find((m: { name: string }) => m.name.endsWith('Oak'));
    expect(oak).toMatchObject({ eligible: false, selectable: true, available: 2 });
    expect(oak.conditions[0]).toMatchObject({ condition: 'provisional-non-kin', exceptionAllowed: true });
    const full = body.matches.find((m: { name: string }) => m.name.endsWith('Full'));
    expect(full).toMatchObject({ selectable: false, available: 0 });
    // Increment 132 (F4 phase 1): a stale version is refused with 409.
    const needs = async (status: number, version: number) =>
      api()
        .put(`/api/v1/casework/removals/${s['removal']}/needs`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send({ answers: { siblingsTogether: true, school: 'SYN Elementary', language: 'English' } })
        .expect(status);
    expect((await needs(409, body.version - 1)).body.code).toBe('VERSION_CONFLICT');
    await needs(200, body.version);
  });

  it('a full or suspended home is refused; an ineligible one needs an exception reason', async () => {
    expect((await place('Full', 40, 422)).body.details[0].code).toBe('NO_CAPACITY');
    expect((await place('Closed', 40, 422)).body.details[0].code).toBe('PROVIDER_SUSPENDED');
    expect((await place('Oak', 40, 422)).body.details[0].code).toBe('EXCEPTION_REASON_REQUIRED');
    await place('Oak', 40, 201, { exceptionReason: 'SYN: the only home near the child’s school tonight.' });
    // The setting by its label, never its code key (live walks).
    expect((await pending('casework.placement')).summary).toMatch(
      /\(Foster family home, non-relative\) · exception: SYN: the only home/,
    );
    await decide('casework.placement', 201);
  });

  it('capacity is checked again when the supervisor approves', async () => {
    // Increment 176: the current placement is exited before the next one (no overlap, FD 15 ¶196).
    const [current] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT id FROM casework.placement WHERE episode_id = $1 AND status = 'approved' AND end_at IS NULL`,
      [s['removal']],
    );
    await api()
      .post(`/api/v1/casework/placements/${current!.id}/transitions/request-exit`)
      .set(await as('caseworker'))
      .send({ exitAt: ago(30), exitType: 'change-of-placement', exitReason: 'child-needs' })
      .expect(201);
    await decide('casework.placement-exit', 201);
    await place('Pine', 20, 201);
    await tenantQuery(t.pool, t.agencyId, `UPDATE provider.provider_ref SET capacity = 0 WHERE id = $1`, [
      id['Pine'],
    ]);
    await decide('casework.placement', 422);
  });
});
