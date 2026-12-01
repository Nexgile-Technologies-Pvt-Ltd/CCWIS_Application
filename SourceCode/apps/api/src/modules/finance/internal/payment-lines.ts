import { ancillaryPayment, payment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { NUMBERING, type Numbering } from '../../workflow/workflow.api.js';

/**
 * Increment 186 (S1 Fin012 r90-91; FD 14 images 6 and 18): what each payment line of a run carries
 * besides its amount.
 * - A maintenance run gives each provider one Payment ID, shared by the provider's lines (the CJAMS
 *   payment statement lists every child paid under it), and each line its Payment Detail ID.
 * - The receivable offset a run takes from a provider (increment 60, Q48-1) is spread over the
 *   provider's lines in the run, oldest service first, so each line shows Gross, Offset and Net.
 */
@Injectable()
export class PaymentLines {
  constructor(@Inject(NUMBERING) private readonly numbering: Numbering) {}

  /** Numbers the maintenance lines of a new run: one payment number per provider. */
  async numberMaintenance(tx: Tx, runId: string): Promise<void> {
    const lines = await tx.db
      .select({ id: payment.id, providerRefId: payment.providerRefId })
      .from(payment)
      .where(eq(payment.runId, runId))
      .orderBy(asc(payment.providerRefId), asc(payment.serviceFrom));
    const numbers = new Map<string, string>();
    for (const line of lines) {
      let number = numbers.get(line.providerRefId);
      if (!number) {
        number = await this.numbering.next(tx, 'payment');
        numbers.set(line.providerRefId, number);
      }
      await tx.db
        .update(payment)
        .set({ paymentNumber: number, detailNumber: await this.numbering.next(tx, 'payment-detail') })
        .where(eq(payment.id, line.id));
    }
  }

  /** An ancillary payment keeps the number the first run that picks it up gives it. */
  async numberAncillary(tx: Tx, runId: string): Promise<void> {
    const rows = await tx.db
      .select({ id: ancillaryPayment.id })
      .from(ancillaryPayment)
      .where(and(eq(ancillaryPayment.runId, runId), isNull(ancillaryPayment.paymentNumber)))
      .orderBy(asc(ancillaryPayment.createdAt));
    for (const r of rows)
      await tx.db
        .update(ancillaryPayment)
        .set({ paymentNumber: await this.numbering.next(tx, 'payment') })
        .where(eq(ancillaryPayment.id, r.id));
  }

  /** Spreads the offset taken from a provider over its lines in the run, oldest service first. */
  async allocateOffset(tx: Tx, runId: string, providerRefId: string, cents: number): Promise<void> {
    let left = cents;
    const board = await tx.db
      .select({ id: payment.id, amountCents: payment.amountCents, offsetCents: payment.offsetCents })
      .from(payment)
      .where(
        and(eq(payment.runId, runId), eq(payment.providerRefId, providerRefId), gt(payment.amountCents, 0)),
      )
      .orderBy(asc(payment.serviceFrom));
    for (const line of board) {
      if (left <= 0) return;
      const take = Math.min(left, line.amountCents - line.offsetCents);
      if (take <= 0) continue;
      await tx.db
        .update(payment)
        .set({ offsetCents: line.offsetCents + take })
        .where(eq(payment.id, line.id));
      left -= take;
    }
    const expenses = await tx.db
      .select({
        id: ancillaryPayment.id,
        amountCents: ancillaryPayment.amountCents,
        offsetCents: ancillaryPayment.offsetCents,
      })
      .from(ancillaryPayment)
      .where(and(eq(ancillaryPayment.runId, runId), eq(ancillaryPayment.providerRefId, providerRefId)))
      .orderBy(asc(ancillaryPayment.fromOn));
    for (const line of expenses) {
      if (left <= 0) return;
      const take = Math.min(left, line.amountCents - line.offsetCents);
      if (take <= 0) continue;
      await tx.db
        .update(ancillaryPayment)
        .set({ offsetCents: line.offsetCents + take })
        .where(eq(ancillaryPayment.id, line.id));
      left -= take;
    }
  }

  /** A cancelled run's ancillary payments go back without the offsets it took. */
  async releaseOffsets(tx: Tx, runId: string): Promise<void> {
    await tx.db.update(ancillaryPayment).set({ offsetCents: 0 }).where(eq(ancillaryPayment.runId, runId));
  }
}
