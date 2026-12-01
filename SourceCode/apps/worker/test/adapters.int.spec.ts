import type { Clock } from '@ccwis/contracts';
import { AFCARS_FILE_ADAPTER, type AdapterDefinition } from '@ccwis/engine-interfaces';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdapterDelivery } from '../src/adapters/adapter-delivery.js';
import { AdapterRouter } from '../src/adapters/adapter-router.js';
import { agencyIds, inAgency } from '../src/adapters/agency-tx.js';
import { EnvEndpointDirectory, EnvSecretResolver } from '../src/adapters/endpoints.js';
import { FileTransport, MockHttpTransport, TransportRegistry } from '../src/adapters/transports.js';

/**
 * Increment 166: outbox event → routed message → delivery → exchange log, against PostgreSQL.
 * The reference `afcars-file` adapter delivers the frozen file to a temporary drop folder; a
 * synthetic `syn-echo` adapter over `mock-http` shows retry with back-off, dead-letter, replay
 * and idempotency. Synthetic data only; no network.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
const SYSTEM = '00000000-0000-7000-8000-000000000000';
const PROMOTED = 'config.ChangePackage.Promoted.v1';

const SYN_ECHO: AdapterDefinition = {
  id: 'syn-echo',
  name: 'SYN echo (test only)',
  description: 'Synthetic adapter for the runtime tests',
  direction: 'outbound',
  consumes: [PROMOTED],
  transports: ['mock-http'],
  payload: 'event',
  mappings: [{ version: 1, fields: [{ from: 'status', to: 'status', required: true }] }],
  settings: [{ key: 'token', label: 'Token', type: 'secret-ref', required: true }],
  retry: { maxAttempts: 3, baseDelayMs: 1_000, maxDelayMs: 4_000 },
  cite: 'test',
};

describe.skipIf(!url)('adapter runtime', () => {
  let pool: pg.Pool;
  let root: string;
  const agency = randomUUID();
  const clock = {
    t: new Date(Date.now() + 60_000),
    now() {
      return new Date(this.t.getTime());
    },
  } as Clock & { t: Date };
  const advance = (ms: number) => (clock.t = new Date(clock.t.getTime() + ms));
  const mock = new MockHttpTransport();
  let router: AdapterRouter;
  let delivery: AdapterDelivery;
  const ids: Record<string, string> = {};
  const xml = '<acf:data xmlns:acf="http://www.acf.hhs.gov"><SYN/></acf:data>';

  const asApp = async (sql: string, params: unknown[] = []) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE ccwis_app');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [agency]);
      const r = await c.query(sql, params);
      await c.query('COMMIT');
      return r.rows;
    } finally {
      c.release();
    }
  };
  const message = async (adapterId: string) =>
    (await asApp('SELECT * FROM interfaces.exchange_message WHERE adapter_id = $1', [adapterId]))[0];
  const attempts = async (messageId: string) =>
    asApp(
      'SELECT attempt_no, outcome, error FROM interfaces.exchange_attempt WHERE message_id = $1 ORDER BY attempt_no',
      [messageId],
    );
  const event = (name: string, payload: unknown, occurredAt = new Date()) =>
    asApp(
      `INSERT INTO audit.outbox_event (id, agency_id, event_name, aggregate_id, correlation_id, payload, occurred_at)
       VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 'synthetic-166', $3, $4) RETURNING id`,
      [agency, name, JSON.stringify(payload), occurredAt],
    );

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    root = await mkdtemp(join(tmpdir(), 'ccwis-syn-166-'));
    await asApp(
      `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
       VALUES ($1, 'SYN Adapter Agency', 'county', 'America/Chicago', $2, $2)`,
      [agency, SYSTEM],
    );
    const enabledAt = new Date(Date.now() - 60_000);
    for (const [adapter, transport, settings] of [
      ['afcars-file', 'file', { subfolder: 'afcars' }],
      ['syn-echo', 'mock-http', { token: 'env:SYN_ECHO_TOKEN' }],
    ] as const)
      await asApp(
        `INSERT INTO interfaces.adapter_config (id, agency_id, adapter_id, enabled, enabled_at, mapping_version, transport,
           endpoint_name, settings, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, true, $3, 1, $4, 'syn-drop', $5, $6, $6)`,
        [agency, adapter, enabledAt, transport, JSON.stringify(settings), SYSTEM],
      );
    const [file] = await asApp(
      `INSERT INTO interfaces.outbound_file (id, agency_id, kind, source_type, source_id, file_name, content_type, content,
         sha256, byte_length, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'afcars-ooh', 'reporting.afcars-run', gen_random_uuid(), 'AFCARS_OOH_27_202609.xml',
         'application/xml', $2, 'syn', 1, $3, $3) RETURNING id`,
      [agency, xml, SYSTEM],
    );
    ids['file'] = file.id;
    const catalogue = [AFCARS_FILE_ADAPTER, SYN_ECHO];
    router = new AdapterRouter(pool, catalogue, clock);
    delivery = new AdapterDelivery(
      pool,
      catalogue,
      new TransportRegistry([new FileTransport(), mock]),
      new EnvEndpointDirectory({ ADAPTER_FILE_ROOT: root }),
      new EnvSecretResolver({ SYN_ECHO_TOKEN: 'synthetic-token' }),
      clock,
    );
  });

  afterAll(async () => {
    // The synthetic agency stays (as every test tenant); its adapters do not stay switched on.
    if (pool) await asApp('UPDATE interfaces.adapter_config SET enabled = false, version = version + 1');
    await pool?.end();
    await rm(root, { recursive: true, force: true });
  });

  it('routes each consumed event once, and nothing from before the adapter was enabled', async () => {
    await event(PROMOTED, { status: 'old' }, new Date(Date.now() - 3_600_000));
    await event('reporting.AfcarsRun.Approved.v1', {
      runId: randomUUID(),
      periodStart: '2026-04-01',
      periodEnd: '2026-09-30',
      fileId: ids['file'],
      childName: 'SYN must not travel',
    });
    await event(PROMOTED, { status: 'promoted' });
    await router.route();
    await router.route();
    const rows = await asApp('SELECT adapter_id, status, idempotency_key FROM interfaces.exchange_message');
    expect(rows.map((r) => r.adapter_id).sort()).toEqual(['afcars-file', 'syn-echo']);
    expect(rows.every((r) => r.status === 'pending')).toBe(true);
  });

  it('delivers the frozen AFCARS file to the drop folder and logs its hash, not its content', async () => {
    await delivery.deliver();
    const file = await readFile(join(root, 'syn-drop', agency, 'afcars', 'AFCARS_OOH_27_202609.xml'), 'utf8');
    expect(file).toBe(xml);
    const m = await message('afcars-file');
    expect(m.status).toBe('delivered');
    expect(m.destination_ref).toBe('AFCARS_OOH_27_202609.xml');
    expect(m.payload_sha256).toBe(createHash('sha256').update(xml, 'utf8').digest('hex'));
    expect(Object.values(m).some((v) => typeof v === 'string' && v.includes('<SYN/>'))).toBe(false);
    expect(await attempts(m.id)).toEqual([{ attempt_no: 1, outcome: 'delivered', error: null }]);
    // The echo adapter delivered too, with the secret resolved by name at delivery time.
    expect((await message('syn-echo')).status).toBe('delivered');
    expect(mock.calls.at(-1)?.hasToken).toBe(true);
  });

  it('retries a failing partner with back-off, then dead-letters it with the reason', async () => {
    await event(PROMOTED, { status: 'second' });
    await router.route();
    mock.failNext = 5;
    await delivery.deliver();
    const rows = await asApp(
      `SELECT * FROM interfaces.exchange_message WHERE adapter_id = 'syn-echo' AND status <> 'delivered'`,
    );
    const m = rows[0];
    ids['retry'] = m.id;
    expect(m.status).toBe('retrying');
    expect(new Date(m.next_attempt_at).getTime()).toBe(clock.now().getTime() + 1_000);
    await delivery.deliver();
    expect((await attempts(m.id)).length).toBe(1);
    advance(1_000);
    await delivery.deliver();
    advance(2_000);
    await delivery.deliver();
    const dead = (await asApp('SELECT * FROM interfaces.exchange_message WHERE id = $1', [m.id]))[0];
    expect(dead.status).toBe('dead-lettered');
    expect(dead.dead_letter_reason).toBe('Failed 3 attempts; last: Error: 503 synthetic partner unavailable');
    expect((await attempts(m.id)).map((a) => a.outcome)).toEqual(['failed', 'failed', 'failed']);
  });

  it('a replayed message is sent again under the same idempotency key, and delivered once', async () => {
    const before = mock.accepted;
    await asApp(
      `UPDATE interfaces.exchange_message SET status = 'pending', next_attempt_at = $2, replay_base = attempts,
         replay_count = replay_count + 1, version = version + 1 WHERE id = $1`,
      [ids['retry'], clock.now()],
    );
    mock.failNext = 0;
    await delivery.deliver();
    const m = (await asApp('SELECT * FROM interfaces.exchange_message WHERE id = $1', [ids['retry']]))[0];
    expect(m.status).toBe('delivered');
    expect(m.attempts).toBe(4);
    expect(mock.accepted).toBe(before + 1);
    expect(mock.calls.filter((c) => c.idempotencyKey === m.idempotency_key).length).toBe(4);
  });

  it('dead-letters at once when the approved run has no file, and when the partner refuses', async () => {
    await event('reporting.AfcarsRun.Approved.v1', {
      runId: randomUUID(),
      periodStart: '2026-04-01',
      periodEnd: '2026-09-30',
      fileId: null,
    });
    await event(PROMOTED, { status: 'refused' });
    await router.route();
    mock.refuse = true;
    await delivery.deliver();
    const dead = await asApp(
      `SELECT adapter_id, dead_letter_reason, attempts FROM interfaces.exchange_message WHERE status = 'dead-lettered' ORDER BY adapter_id`,
    );
    expect(dead).toEqual([
      {
        adapter_id: 'afcars-file',
        attempts: 1,
        dead_letter_reason: 'Refused: PermanentDeliveryError: Mapping v1: The source has no fileId.',
      },
      {
        adapter_id: 'syn-echo',
        attempts: 1,
        dead_letter_reason: 'Refused: PermanentDeliveryError: 422 the partner refused the message',
      },
    ]);
  });

  it('reads one agency at a time: the other agency outbox is invisible, the scheduler sees ids only (increment 167)', async () => {
    const other = randomUUID();
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE ccwis_app');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [other]);
      await c.query(
        `INSERT INTO audit.outbox_event (id, agency_id, event_name, aggregate_id, correlation_id, payload, occurred_at)
         VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 'synthetic-167', '{"status":"SYN"}', now())`,
        [other, PROMOTED],
      );
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    // In this agency's transaction the runtime sees none of the other agency's events, even when it asks.
    const seen = await inAgency(
      pool,
      agency,
      'syn-167',
      async (q) =>
        (await q.query('SELECT count(*)::int AS n FROM audit.outbox_event WHERE agency_id = $1', [other]))
          .rows[0].n,
    );
    expect(seen).toBe(0);
    const own = await inAgency(
      pool,
      other,
      'syn-167',
      async (q) =>
        (await q.query('SELECT count(*)::int AS n FROM audit.outbox_event WHERE agency_id = $1', [other]))
          .rows[0].n,
    );
    expect(own).toBe(1);
    // No transaction without an agency.
    await expect(inAgency(pool, '', 'syn-167', async () => 0)).rejects.toThrow(/one agency/);
    // The scheduler reads agency ids and status columns only: no events, no payloads.
    await expect(agencyIds(pool, 'syn-167', 'SELECT agency_id FROM audit.outbox_event')).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      agencyIds(pool, 'syn-167', 'SELECT agency_id, aggregate_id AS x FROM interfaces.exchange_message'),
    ).rejects.toThrow(/permission denied/);
    expect(
      await agencyIds(
        pool,
        'syn-167',
        'SELECT DISTINCT agency_id FROM interfaces.adapter_config WHERE enabled',
      ),
    ).toContain(agency);
  });
});
