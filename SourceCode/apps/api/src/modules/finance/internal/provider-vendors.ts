import { ValidationError } from '@ccwis/contracts';
import { ancillaryAdjustment, ancillaryPayment, maintenanceAdjustment, payment, vendor } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';

/**
 * Q72-1 (increment 77): when `finance.vendor-settings` `require-provider-vendor` is `yes`, a
 * maintenance (board) or ancillary run pays only providers linked to an active vendor with a
 * statewide number (FR8.21 for provider payments; D-4 vendors linked to providers). The run is not
 * created, and the providers to register are named, until each has one. Default `no`.
 */
@Injectable()
export class ProviderVendors {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  async assertPayable(tx: Tx, runId: string): Promise<void> {
    const r = await this.defs.decide(tx, 'finance.vendor-settings', { setting: 'require-provider-vendor' });
    if (String(r.outputs[0]?.['value'] ?? 'no') !== 'yes') return;
    const ids = new Set<string>();
    for (const t of [payment, maintenanceAdjustment, ancillaryPayment, ancillaryAdjustment])
      for (const row of await tx.db.select({ id: t.providerRefId }).from(t).where(eq(t.runId, runId)))
        ids.add(row.id);
    if (!ids.size) return;
    const linked = await tx.db
      .select({ providerRefId: vendor.providerRefId })
      .from(vendor)
      .where(
        and(
          inArray(vendor.providerRefId, [...ids]),
          eq(vendor.status, 'active'),
          isNotNull(vendor.vendorNumber),
        ),
      );
    const ok = new Set(linked.map((v) => v.providerRefId));
    const missing = [...ids].filter((id) => !ok.has(id));
    if (!missing.length) return;
    const names: string[] = [];
    for (const id of missing) names.push((await this.providers.get(tx, id)).name);
    const message = `Register an active vendor with a statewide number for: ${names.sort().join(', ')}.`;
    throw new ValidationError(message, [{ field: 'providers', code: 'NO_ACTIVE_VENDOR', message }]);
  }
}
