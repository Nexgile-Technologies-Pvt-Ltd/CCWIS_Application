import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobRunner } from '../src/modules/workflow/internal/job-runner.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 136 (F3): record views are logged; the audit job seals the tenant's audit records into a
 * hash chain; the integrity check finds a record changed behind the application's back. Synthetic.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const SYSTEM = '00000000-0000-7000-8000-000000000000';

describe.skipIf(!url)('Audit (increment 136)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  let report = '';

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        auditor: [
          ['platform.session.read', 'read'],
          ['audit.integrity.read', 'read'],
        ],
      },
      { intakeWorker: ['intake'], auditor: ['auditor'] },
      { productDefaults: true },
    )) as T;
    report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'other' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  const integrity = async () =>
    (
      await api()
        .get('/api/v1/audit/integrity')
        .set(await as('auditor'))
        .expect(200)
    ).body as {
      table: string;
      sealed: number;
      unsealed: number;
      intact: boolean;
      brokenAt: { id: string } | null;
    }[];
  const runJobs = () =>
    t.app
      .get(JobRunner)
      .runDue({ agencyId: t.agencyId, userId: SYSTEM, correlationId: 'syn-jobs' }, ['audit.seal']);

  it('logs the opening of a single record, and the report write itself', async () => {
    await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .expect(200);
    const views = await tenantQuery<{ actor_id: string }>(
      t.pool,
      t.agencyId,
      `SELECT actor_id FROM audit.audit_event WHERE action = 'intake.report.viewed' AND entity_id = $1`,
      [report],
    );
    expect(views.map((v) => v.actor_id)).toEqual([t.users['intakeWorker']!.id]);
    const writes = await tenantQuery<{ action: string; actor_id: string }>(
      t.pool,
      t.agencyId,
      `SELECT action, actor_id FROM audit.row_change WHERE table_name = 'intake.report' AND row_id = $1`,
      [report],
    );
    expect(writes).toEqual([{ action: 'insert', actor_id: t.users['intakeWorker']!.id }]);
    // A list is not logged.
    await api()
      .get('/api/v1/intake/reports?scope=mine')
      .set(await as('intakeWorker'))
      .expect(200);
    const listViews = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT 1 FROM audit.audit_event WHERE action LIKE '%.viewed' AND entity_id <> $1`,
      [report],
    );
    expect(listViews).toEqual([]);
  });

  it('seals the audit records into a chain the integrity check verifies', async () => {
    const before = await integrity();
    expect(before.every((c) => c.unsealed > 0)).toBe(true);
    const outcomes = await runJobs();
    expect(outcomes.find((o) => o.job === 'audit.seal')?.status).toBe('done');
    const after = await integrity();
    // The job runner records its own run afterwards: those few rows wait for the next seal.
    for (const c of after) expect(c).toMatchObject({ intact: true, brokenAt: null });
    for (const [i, c] of after.entries()) expect(c.sealed).toBeGreaterThanOrEqual(before[i]!.unsealed);
    expect(after.every((c) => c.sealed > 0)).toBe(true);
    // The intake worker may not run the check.
    await api()
      .get('/api/v1/audit/integrity')
      .set(await as('intakeWorker'))
      .expect(403);
  });

  it('finds a sealed record changed behind the application (database triggers bypassed)', async () => {
    const [victim] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT id FROM audit.row_change WHERE row_id = $1`,
      [report],
    );
    // As the database owner with triggers off: what an attacker with direct access would do.
    const c = await t.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query(
        `UPDATE audit.row_change SET after = jsonb_set(after, '{status}', '"forged"') WHERE id = $1`,
        [victim!.id],
      );
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    const chain = (await integrity()).find((r) => r.table === 'audit.row_change')!;
    expect(chain.intact).toBe(false);
    expect(chain.brokenAt?.id).toBe(victim!.id);
  });
});
