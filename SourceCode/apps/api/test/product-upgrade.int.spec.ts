import { PRODUCT_DEFAULTS, ROLE_GRANTS } from '@ccwis/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS_LOADER, type ProductDefaultsLoader } from '../src/modules/config/config.api.js';
import { UnitOfWork } from '../src/infrastructure/unit-of-work.js';
import { startTenant, type TestTenant } from './support.js';

/**
 * A product release that changes a code table on a later day than the previous release (ADR-0011):
 * the earlier values end, so each value has exactly one current row. Found on localhost in
 * increment 17, where the intake purposes appeared twice. Synthetic tenant.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

const SYSTEM = '00000000-0000-7000-8000-000000000000';
const TABLE = 'intake-purpose';

describe.skipIf(!url)('Product release upgrade of a code table on a later day', () => {
  let t: TestTenant;

  beforeAll(async () => {
    t = await startTenant(
      { intake: ROLE_GRANTS['intake']! },
      { intakeWorker: ['intake'] },
      { productDefaults: true },
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('ends the earlier values and keeps one current row per value', async () => {
    const q = (sql: string) => t.pool.query(sql, [t.agencyId, TABLE]);
    // The previous release: a day earlier, without the last value; it is a different release.
    await q(
      `UPDATE config.code_value SET effective_from = effective_from - 1
         WHERE agency_id = $1 AND table_key = $2`,
    );
    await q(
      `UPDATE config.configuration_version v
          SET payload = jsonb_set(v.payload, '{values}', (v.payload->'values') - (jsonb_array_length(v.payload->'values') - 1))
         FROM config.configuration_object o
        WHERE o.id = v.object_id AND o.agency_id = $1 AND o.key = $2 AND v.status = 'effective'`,
    );
    await t.pool.query(
      `UPDATE config.change_package SET title = title || ' (earlier)'
        WHERE agency_id = $1 AND title LIKE 'Product defaults %'`,
      [t.agencyId],
    );

    const loader = t.app.get<ProductDefaultsLoader>(PRODUCT_DEFAULTS_LOADER);
    const result = await t.app
      .get(UnitOfWork)
      .run({ agencyId: t.agencyId, userId: SYSTEM, correlationId: 'test-upgrade' }, (tx) => loader.load(tx));
    expect(result.loaded).toBe(true);

    const current = (
      await q(
        `SELECT value_key, count(*)::int AS n FROM config.code_value
          WHERE agency_id = $1 AND table_key = $2 AND effective_to IS NULL GROUP BY value_key`,
      )
    ).rows as { value_key: string; n: number }[];
    const expected = PRODUCT_DEFAULTS.codeTables.find((c) => c.key === TABLE)!.values.map((v) => v.key);
    expect(current.map((r) => r.value_key).sort()).toEqual([...expected].sort());
    expect(current.every((r) => r.n === 1)).toBe(true);
  });
});
