import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { vendor } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** Audit entity type of the vendor register (as `vendors.ts`). */
const VENDOR_RECORD = 'finance.vendors';

/** The categories, each from code table `provider-category`, without repeats. */
export async function cleanCategories(
  tx: Tx,
  codes: CodeTableReader,
  categories: readonly string[] | undefined,
): Promise<string[]> {
  const unique = [...new Set(categories ?? [])];
  await assertCodes(
    tx,
    codes,
    unique.map((value) => ({ field: 'categories', table: 'provider-category', value })),
  );
  return unique;
}

/**
 * Increment 187 (FD 14 image 2; FIN-VEN-7): a vendor is paid only under a payable category
 * (`finance.vendor-settings` `payable-categories`: Placement and Vendor (Paid Service)); a vendor
 * that is only a Community (Non-Paid Service) provider is not. A vendor with no category is paid.
 */
export async function assertPayableCategories(
  tx: Tx,
  defs: DefinitionReader,
  row: { legalName: string; categories: readonly string[] },
): Promise<void> {
  if (!row.categories.length) return;
  const r = await defs.decide(tx, 'finance.vendor-settings', { setting: 'payable-categories' });
  const payable = String(r.outputs[0]?.['value'] ?? 'placement,vendor')
    .split(',')
    .map((s) => s.trim());
  if (!row.categories.some((c) => payable.includes(c)))
    throw new InvalidTransitionError(`${row.legalName} provides non-paid services only and is not paid.`);
}

/** Increment 187 (FIN-VEN-7): the finance worker sets a vendor's provider categories (audited). */
@Injectable()
export class VendorCategories {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  set(actor: ActorContext, id: string, categories: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(vendor).where(eq(vendor.id, id));
      if (!row) throw new NotFoundError('Vendor not found');
      const clean = await cleanCategories(tx, this.codes, categories);
      await tx.db
        .update(vendor)
        .set({ categories: clean, version: row.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(vendor.id, id));
      await tx.audit({
        action: 'finance.vendor-categories-set',
        entityType: VENDOR_RECORD,
        entityId: id,
        before: { categories: row.categories },
        after: { categories: clean },
      });
      return { id, categories: clean };
    });
  }
}
