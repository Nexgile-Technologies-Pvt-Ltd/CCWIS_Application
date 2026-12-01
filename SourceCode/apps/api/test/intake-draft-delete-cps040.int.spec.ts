import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * CPS-040 (client defects 2026-11): the intake worker deletes a draft intake they no longer need.
 * Only a draft, only by the worker whose draft it is, with the version last read. The record is
 * kept and marked deleted: it leaves the report, the lists and the workload, its open timers stop,
 * and the deletion is audited and published. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('CPS-040 delete a draft intake', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());

  const draft = async (who = 'intakeWorker') =>
    (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as(who))
        .send({ channel: 'phone' })
        .expect(201)
    ).body as { id: string; version: number; reportNumber: string };

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']!, casesup: ROLE_GRANTS['casesup']! },
      { intakeWorker: ['intake'], otherIntake: ['intake'], supervisor: ['casesup'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the worker deletes their draft; it leaves the report, the list and the timers, and is audited', async () => {
    const r = await draft();
    // Another intake worker may not delete it; a stale version is refused; If-Match is required.
    await api()
      .delete(`/api/v1/intake/reports/${r.id}`)
      .set(await as('otherIntake'))
      .set('If-Match', String(r.version))
      .expect(403);
    await api()
      .delete(`/api/v1/intake/reports/${r.id}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(r.version + 5))
      .expect(409);
    await api()
      .delete(`/api/v1/intake/reports/${r.id}`)
      .set(await as('intakeWorker'))
      .expect(422);

    await api()
      .delete(`/api/v1/intake/reports/${r.id}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(r.version))
      .expect(200);

    await api()
      .get(`/api/v1/intake/reports/${r.id}`)
      .set(await as('intakeWorker'))
      .expect(404);
    const list = await api()
      .get('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .expect(200);
    const rows = (Array.isArray(list.body) ? list.body : (list.body.items ?? [])) as { id: string }[];
    expect(rows.map((x) => x.id)).not.toContain(r.id);

    const timers = await tenantQuery<{ status: string }>(
      t.pool,
      t.agencyId,
      'SELECT status FROM workflow.timer WHERE record_id = $1',
      [r.id],
    );
    expect(timers.length).toBeGreaterThan(0);
    expect(timers.every((x) => x.status !== 'open')).toBe(true);

    const audit = await tenantQuery<{ action: string; before: { reportNumber: string } }>(
      t.pool,
      t.agencyId,
      `SELECT action, before FROM audit.audit_event WHERE entity_id = $1 AND action = 'report.deleted'`,
      [r.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.before.reportNumber).toBe(r.reportNumber);
    const events = await tenantQuery<{ event_name: string }>(
      t.pool,
      t.agencyId,
      'SELECT event_name FROM audit.outbox_event WHERE aggregate_id = $1',
      [r.id],
    );
    expect(events.map((e) => e.event_name)).toContain('intake.Report.Deleted.v1');

    // Deleted once: a second delete finds nothing.
    await api()
      .delete(`/api/v1/intake/reports/${r.id}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(r.version + 1))
      .expect(404);
  });

  it('a report that is no longer a draft cannot be deleted', async () => {
    const r = await draft();
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE intake.report SET status = 'pending-approval' WHERE id = $1`,
      [r.id],
    );
    const res = await api()
      .delete(`/api/v1/intake/reports/${r.id}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(r.version));
    expect([409, 422]).toContain(res.status);
    await api()
      .get(`/api/v1/intake/reports/${r.id}`)
      .set(await as('intakeWorker'))
      .expect(200);
  });
});
