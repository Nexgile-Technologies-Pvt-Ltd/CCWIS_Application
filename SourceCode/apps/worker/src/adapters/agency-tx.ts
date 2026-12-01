import type pg from 'pg';

/** The system user the runtime acts as (the platform's system user id). */
export const SYSTEM_USER_ID = '00000000-0000-7000-8000-000000000000';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One transaction as the adapter runtime (increment 166) for ONE agency: role
 * `ccwis_adapter_runtime` with the agency set, so the tenant policies return and accept only that
 * agency's rows (increment 167: the role no longer bypasses row-level security) and the row audit
 * records the agency, the system user and the correlation id. Never held while a transport is called.
 */
export async function inAgency<T>(
  pool: pg.Pool,
  agencyId: string,
  correlationId: string,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  if (!UUID.test(agencyId)) throw new Error('The adapter runtime works for one agency at a time');
  return run(pool, 'ccwis_adapter_runtime', agencyId, correlationId, work);
}

/**
 * Increment 167: which agencies have adapter work, as the scheduler role
 * `ccwis_adapter_scheduler`. It may read only the agency id and the status columns of the adapter
 * configuration and the exchange log (column grants), never an event, a payload or a file, so
 * finding the agencies cannot read another agency's data. Each agency is then served by `inAgency`.
 */
export async function agencyIds(
  pool: pg.Pool,
  correlationId: string,
  query: string,
  params: unknown[] = [],
): Promise<string[]> {
  return run(pool, 'ccwis_adapter_scheduler', null, correlationId, async (c) =>
    (await c.query<{ agency_id: string }>(query, params)).rows.map((r) => r.agency_id),
  );
}

async function run<T>(
  pool: pg.Pool,
  role: 'ccwis_adapter_runtime' | 'ccwis_adapter_scheduler',
  agencyId: string | null,
  correlationId: string,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE ${role}`);
    await client.query(
      `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true),
              set_config('app.correlation_id', $3, true)`,
      [agencyId ?? '', SYSTEM_USER_ID, correlationId],
    );
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
