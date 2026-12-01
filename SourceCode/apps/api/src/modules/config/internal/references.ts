import type { ErrorDetail } from '@ccwis/contracts';
import { configurationObject, configurationVersion } from '@ccwis/db';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ConfigObjectType } from '../config.api.js';
import type { CaseTypePayload, FormPayload } from './payload-schemas.js';

interface PackageItem {
  readonly type: ConfigObjectType;
  readonly key: string;
  readonly payload: unknown;
}

/**
 * "No dangling keys" (phase 2 §5.1 Validate): every key a version references must exist in the
 * same package or be effective already.
 */
export async function findDanglingReferences(tx: Tx, items: readonly PackageItem[]): Promise<ErrorDetail[]> {
  const wanted = items.flatMap(referencesOf);
  if (wanted.length === 0) return [];
  const inPackage = new Set(items.map((i) => `${i.type}:${i.key}`));
  const effective = await tx.db
    .selectDistinct({ type: configurationObject.type, key: configurationObject.key })
    .from(configurationObject)
    .innerJoin(configurationVersion, eq(configurationVersion.objectId, configurationObject.id))
    .where(
      and(
        eq(configurationVersion.status, 'effective'),
        inArray(
          configurationObject.key,
          wanted.map((w) => w.key),
        ),
      ),
    );
  const known = new Set([...inPackage, ...effective.map((e) => `${e.type}:${e.key}`)]);
  return wanted
    .filter((w) => !known.has(`${w.type}:${w.key}`))
    .map((w) => ({
      field: `${w.from}`,
      code: 'REFERENCE_MISSING',
      message: `${w.from} refers to ${w.type} "${w.key}", which is neither in this package nor effective`,
    }));
}

function referencesOf(item: PackageItem): { type: ConfigObjectType; key: string; from: string }[] {
  const from = `${item.type}:${item.key}`;
  if (item.type === 'case-type') {
    const p = item.payload as CaseTypePayload;
    return [
      { type: 'workflow', key: p.workflowKey, from },
      ...p.formKeys.map((key) => ({ type: 'form' as const, key, from })),
      ...p.codeTableKeys.map((key) => ({ type: 'code-table' as const, key, from })),
    ];
  }
  if (item.type === 'form') {
    const p = item.payload as FormPayload;
    return p.sections
      .flatMap((s) => s.fields)
      .filter((f) => f.codeTable)
      .map((f) => ({ type: 'code-table' as const, key: f.codeTable ?? '', from }));
  }
  return [];
}
