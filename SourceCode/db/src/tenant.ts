import type { PoolClient } from 'pg';

/**
 * Runs `work` in a transaction with the tenant context set (engineering-standard §6.3, ADR-007).
 * `SET LOCAL` keeps the setting inside the transaction, so a pooled connection never leaks it.
 */
export async function withTenant<T>(
  client: PoolClient,
  tenantId: string,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}
