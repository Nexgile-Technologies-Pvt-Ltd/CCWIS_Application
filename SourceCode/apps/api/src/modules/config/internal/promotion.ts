import { codeValue, configurationObject, configurationVersion } from '@ccwis/db';
import { and, eq, isNull, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { RoleConfigApplier } from '../../authz/authz.api.js';
import type { CodeTablePayload, RolePayload } from './payload-schemas.js';

type VersionRow = typeof configurationVersion.$inferSelect;
type ObjectRow = typeof configurationObject.$inferSelect;

/**
 * Makes every version in a package effective from `today` (phase 2 §5.1 Publish, §5.2 binding):
 * the previous effective version of each object is retired, never rewritten; code tables are
 * materialised as keyed code values; roles are applied by authz in the same transaction.
 */
export async function promoteVersions(
  tx: Tx,
  rows: readonly { version: VersionRow; object: ObjectRow }[],
  today: string,
  roles: RoleConfigApplier,
): Promise<void> {
  for (const { version, object } of rows) {
    await retirePrevious(tx, object.id, version.id, today);
    await tx.db
      .update(configurationVersion)
      .set({ status: 'effective', effectiveFrom: today, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(configurationVersion.id, version.id));
    if (object.type === 'code-table') await materialiseCodeTable(tx, object.key, version, today);
    if (object.type === 'role')
      await roles.apply(tx, toRoleConfig(object.key, version.payload as RolePayload));
  }
}

async function retirePrevious(tx: Tx, objectId: string, keepId: string, today: string): Promise<void> {
  await tx.db
    .update(configurationVersion)
    .set({ status: 'retired', effectiveTo: today, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(
      and(
        eq(configurationVersion.objectId, objectId),
        eq(configurationVersion.status, 'effective'),
        ne(configurationVersion.id, keepId),
      ),
    );
}

/** Ends the current values of a code table and writes the version's values from today. */
export async function materialiseCodeTable(
  tx: Tx,
  tableKey: string,
  version: Pick<VersionRow, 'id' | 'payload'>,
  today: string,
): Promise<void> {
  const payload = version.payload as CodeTablePayload;
  await tx.db
    .update(codeValue)
    .set({ effectiveTo: today, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(
      and(
        eq(codeValue.tableKey, tableKey),
        isNull(codeValue.effectiveTo),
        ne(codeValue.effectiveFrom, today),
      ),
    );
  for (const [index, value] of payload.values.entries()) {
    const row = {
      label: value.label,
      sortOrder: value.sortOrder ?? index,
      federalMapping: value.federalMapping ?? null,
      sourceVersionId: version.id,
      effectiveTo: null,
      updatedBy: tx.actor.userId,
      updatedAt: tx.now,
    };
    await tx.db
      .insert(codeValue)
      .values({
        ...row,
        agencyId: tx.actor.agencyId,
        tableKey,
        valueKey: value.key,
        effectiveFrom: today,
        createdBy: tx.actor.userId,
      })
      .onConflictDoUpdate({
        target: [codeValue.agencyId, codeValue.tableKey, codeValue.valueKey, codeValue.effectiveFrom],
        set: row,
      });
  }
}

function toRoleConfig(key: string, payload: RolePayload) {
  return {
    key,
    name: payload.name,
    portal: payload.portal ?? false,
    permissions: payload.permissions.map((p) => ({
      key: p.key as `${string}.${string}.${string}`,
      level: p.level,
      scope: p.scope,
    })),
  };
}
