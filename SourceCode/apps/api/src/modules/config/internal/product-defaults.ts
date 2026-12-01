import { changePackage, configurationObject, configurationVersion } from '@ccwis/db';
import { PRODUCT_DEFAULTS } from '@ccwis/model';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import type { ProductDefaultsLoader } from '../config.api.js';
import { materialiseCodeTable } from './promotion.js';

const RELEASE_TITLE = 'Product defaults ';

/** Same configuration content, ignoring key order (payloads round-trip through jsonb). */
function sameContent(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

/**
 * What a product release does with one configuration item (ADR-0011): add it when new or when
 * the release changed it, leave it when unchanged, and never replace an agency's own version.
 */
export function planUpgrade(
  current: { payload: unknown; fromRelease: boolean } | null,
  next: unknown,
): 'apply' | 'unchanged' | 'keep-override' {
  if (!current) return 'apply';
  if (sameContent(current.payload, next)) return 'unchanged';
  return current.fromRelease ? 'apply' : 'keep-override';
}

type Item = { type: 'workflow' | 'rule' | 'form' | 'code-table'; key: string; payload: unknown };

/**
 * Loads the product-default configuration release into a tenant as one promoted change package
 * authored by the release (decision D1-7: product defaults are approved by the product release
 * process, not by an agency administrator). Idempotent per release. A later release adds a new
 * version only for items whose content changed and that the agency has not overridden (ADR-0011);
 * versions are never edited in place.
 */
@Injectable()
export class DbProductDefaultsLoader implements ProductDefaultsLoader {
  constructor(@Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar) {}

  async load(tx: Tx): Promise<{ release: string; loaded: boolean }> {
    const title = `${RELEASE_TITLE}${PRODUCT_DEFAULTS.release}`;
    const [existing] = await tx.db
      .select({ id: changePackage.id })
      .from(changePackage)
      .where(eq(changePackage.title, title));
    if (existing) return { release: PRODUCT_DEFAULTS.release, loaded: false };
    const items: Item[] = [
      ...PRODUCT_DEFAULTS.workflows.map((w) => ({ type: 'workflow' as const, key: w.key, payload: w })),
      ...PRODUCT_DEFAULTS.rules.map((r) => ({ type: 'rule' as const, key: r.key, payload: r })),
      ...PRODUCT_DEFAULTS.forms.map((f) => ({ type: 'form' as const, key: f.key, payload: f })),
      ...PRODUCT_DEFAULTS.codeTables.map((t) => ({ type: 'code-table' as const, key: t.key, payload: t })),
    ];
    const by = tx.actor.userId;
    const [pkg] = await tx.db
      .insert(changePackage)
      .values({
        agencyId: tx.actor.agencyId,
        title,
        status: 'promoted',
        workflowVersion: 1,
        submittedBy: by,
        submittedAt: tx.now,
        approvedBy: by,
        approvedAt: tx.now,
        approvalNote: 'Product release',
        promotedAt: tx.now,
        createdBy: by,
        updatedBy: by,
      })
      .returning({ id: changePackage.id });
    if (!pkg) throw new Error('Insert returned nothing');
    // Effective from today in the agency time zone, the same calendar lookups use (§6.11).
    const today = await this.calendar.today(tx);
    const applied: string[] = [];
    const keptOverrides: string[] = [];
    for (const item of items) {
      const objectId = await this.ensureObject(tx, item);
      const versions = await tx.db
        .select()
        .from(configurationVersion)
        .where(eq(configurationVersion.objectId, objectId))
        .orderBy(desc(configurationVersion.versionNo));
      const current = versions.find((v) => v.status === 'effective');
      const plan = planUpgrade(
        current
          ? {
              payload: current.payload,
              fromRelease: await this.fromProductRelease(tx, current.changePackageId),
            }
          : null,
        item.payload,
      );
      if (plan === 'unchanged') continue;
      if (plan === 'keep-override') {
        keptOverrides.push(`${item.type}:${item.key}`);
        continue;
      }
      const [version] = await tx.db
        .insert(configurationVersion)
        .values({
          agencyId: tx.actor.agencyId,
          objectId,
          changePackageId: pkg.id,
          versionNo: (versions[0]?.versionNo ?? 0) + 1,
          status: 'effective',
          effectiveFrom: today,
          payload: item.payload,
          createdBy: by,
          updatedBy: by,
        })
        .returning({ id: configurationVersion.id });
      if (!version) throw new Error('Insert returned nothing');
      if (current)
        await tx.db
          .update(configurationVersion)
          .set({ status: 'retired', effectiveTo: today, updatedBy: by, updatedAt: tx.now })
          .where(eq(configurationVersion.id, current.id));
      applied.push(`${item.type}:${item.key}`);
      // Same path as an agency promotion: earlier values end today, so an upgrade on a later day
      // does not leave two current rows per value.
      if (item.type === 'code-table')
        await materialiseCodeTable(tx, item.key, { id: version.id, payload: item.payload }, today);
    }
    await tx.audit({
      action: 'config.product-defaults-loaded',
      entityType: 'config.change_package',
      entityId: pkg.id,
      after: { release: PRODUCT_DEFAULTS.release, applied, keptOverrides },
    });
    return { release: PRODUCT_DEFAULTS.release, loaded: true };
  }

  /** True when the version came from a product release rather than an agency change package. */
  private async fromProductRelease(tx: Tx, changePackageId: string | null): Promise<boolean> {
    if (!changePackageId) return false;
    const [row] = await tx.db
      .select({ title: changePackage.title })
      .from(changePackage)
      .where(eq(changePackage.id, changePackageId));
    return Boolean(row?.title.startsWith(RELEASE_TITLE));
  }

  private async ensureObject(tx: Tx, item: Item): Promise<string> {
    const [found] = await tx.db
      .select({ id: configurationObject.id })
      .from(configurationObject)
      .where(and(eq(configurationObject.type, item.type), eq(configurationObject.key, item.key)));
    if (found) return found.id;
    const [created] = await tx.db
      .insert(configurationObject)
      .values({
        agencyId: tx.actor.agencyId,
        type: item.type,
        key: item.key,
        ownerScope: 'product',
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning({ id: configurationObject.id });
    if (!created) throw new Error('Insert returned nothing');
    return created.id;
  }
}
