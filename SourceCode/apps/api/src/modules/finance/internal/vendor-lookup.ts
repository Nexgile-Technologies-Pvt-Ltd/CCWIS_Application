import { vendor } from '@ccwis/db';
import { inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

/** What a payment list shows about the payee's vendor record (never the tax id itself). */
export interface PayeeVendor {
  readonly vendorId: string;
  readonly vendorNumber: string | null;
  /** Last four digits only; the full tax id is revealed through the audited vendor reveal (D-6). */
  readonly tinMasked: string;
  readonly tinType: string;
  readonly address: string;
  readonly reportable1099: boolean;
  readonly type1099: string;
  /** Increment 187 (FIN-VEN-7): code table `provider-category`. */
  readonly categories: readonly string[];
}

export const maskTin = (last4: string) => `•••-••-${last4}`;

/**
 * Increment 186 (S1 r89 and r98; FD 14 images 6 and 15: Provider ID, Payee Name, Mail Code, Tax ID
 * with the eye): the vendor record linked to each placement provider (D-4), the active one first.
 */
export async function payeeVendors(
  tx: Tx,
  providerRefIds: readonly string[],
): Promise<Map<string, PayeeVendor>> {
  const out = new Map<string, PayeeVendor>();
  if (!providerRefIds.length) return out;
  const rows = await tx.db
    .select()
    .from(vendor)
    .where(inArray(vendor.providerRefId, [...providerRefIds]));
  rows.sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active'));
  for (const r of rows) {
    if (!r.providerRefId || out.has(r.providerRefId)) continue;
    out.set(r.providerRefId, {
      vendorId: r.id,
      vendorNumber: r.vendorNumber,
      tinMasked: maskTin(r.tinLast4),
      tinType: r.tinType,
      address: r.address,
      reportable1099: r.reportable1099,
      type1099: r.type1099,
      categories: r.categories,
    });
  }
  return out;
}
