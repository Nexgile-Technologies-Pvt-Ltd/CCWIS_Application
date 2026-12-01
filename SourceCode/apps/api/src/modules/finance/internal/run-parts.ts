import { ancillaryAdjustment, ancillaryPayment, paPayment } from '@ccwis/db';
import type { Actor } from '@ccwis/engine-workflow';
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { AncillaryAdjustments } from './ancillary-adjustments.js';
import { AncillaryPayments } from './ancillary-payments.js';
import { MaintenanceAdjustments } from './maintenance-adjustments.js';
import { PaPayments } from './pa-payments.js';
import { PaymentLines } from './payment-lines.js';
import { ProviderVendors } from './provider-vendors.js';
import { ReceivableRuns } from './receivable-runs.js';
import { SubsidyPayments } from './subsidy-run.js';

/**
 * What a payment run carries besides its maintenance payments, built, settled and released together
 * (increments 46–60, 273): subsidy payments, vendor invoices, ancillary payments and their adjustments,
 * maintenance adjustments, and the receivables the run raises or offsets.
 */
@Injectable()
export class RunParts {
  constructor(
    private readonly vendors: PaPayments,
    private readonly ancillary: AncillaryPayments,
    private readonly adjustments: AncillaryAdjustments,
    private readonly maintenance: MaintenanceAdjustments,
    private readonly receivables: ReceivableRuns,
    private readonly providerVendors: ProviderVendors,
    private readonly lines: PaymentLines,
    private readonly subsidies: SubsidyPayments,
  ) {}

  /** Q72-1 (increment 77): providers paid by the run have an active vendor, when the agency requires it. */
  assertProvidersPayable(tx: Tx, runId: string) {
    return this.providerVendors.assertPayable(tx, runId);
  }

  /** The items of a subsidy, vendor or ancillary run (recoveries offset the ancillary total). */
  async build(
    tx: Tx,
    runId: string,
    type: 'subsidy' | 'vendor' | 'ancillary',
    month: string,
  ): Promise<{ count: number; total: number; ive?: number; skipped?: number }> {
    // Increment 273 (ADR-014): guardianship and adoption subsidies from approved rate periods.
    if (type === 'subsidy') return this.subsidies.build(tx, runId, month);
    if (type === 'vendor') return this.vendors.build(tx, runId);
    const paid = await this.ancillary.build(tx, runId);
    // Increment 186 (FD 14 Payment ID): the run numbers the ancillary payments it picks up.
    await this.lines.numberAncillary(tx, runId);
    const adjusted = await this.adjustments.build(tx, runId);
    return { count: paid.count + adjusted.count, total: paid.total + adjusted.total };
  }

  /** Increment 186 (S1 r90): one payment number per provider, and a detail number per line. */
  numberMaintenance(tx: Tx, runId: string) {
    return this.lines.numberMaintenance(tx, runId);
  }

  /** Approved adjustments of earlier maintenance payments (increment 59). */
  maintenanceAdjustments(tx: Tx, runId: string) {
    return this.maintenance.build(tx, runId);
  }

  /** Shortfalls become receivables; open receivables are offset (increment 60). */
  receivablesFor(tx: Tx, runId: string) {
    return this.receivables.applyToRun(tx, runId);
  }

  /** The run's approval pays, settles and posts everything it carries, paid on the agency date. */
  async settle(tx: Tx, runId: string, actor: Actor, paidOn: string): Promise<void> {
    await this.subsidies.setStatus(tx, runId, 'approved');
    await this.vendors.settle(tx, runId, 'paid', actor);
    await this.ancillary.settle(tx, runId, 'paid', actor);
    await this.adjustments.settle(tx, runId, 'settled', actor);
    await this.maintenance.settle(tx, runId, 'settled', actor);
    await this.receivables.settle(tx, runId, 'approved', actor);
    // Increment 186 (FD 14 images 11 and 15 Payment Date).
    for (const t of [paPayment, ancillaryPayment, ancillaryAdjustment])
      await tx.db.update(t).set({ paidOn }).where(eq(t.runId, runId));
  }

  /** The run's cancellation releases everything it carries for the next run. */
  async release(tx: Tx, runId: string): Promise<void> {
    await this.subsidies.setStatus(tx, runId, 'cancelled');
    await this.vendors.settle(tx, runId, 'released');
    await this.lines.releaseOffsets(tx, runId);
    await this.ancillary.settle(tx, runId, 'released');
    await this.adjustments.settle(tx, runId, 'released');
    await this.maintenance.settle(tx, runId, 'released');
    await this.receivables.settle(tx, runId, 'cancelled');
  }
}
