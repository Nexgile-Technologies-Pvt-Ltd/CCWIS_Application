import { ValidationError } from '@ccwis/contracts';
import { ancillaryPayment, payment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { localDate } from './months.js';

/** A payment a receivable can be tied to (FD 14 image 14 "Original Payment"). */
export interface OriginalPayment {
  /** Code table `receivable-payment-type`. */
  readonly type: 'foster-care' | 'ancillary-payment';
  readonly id: string;
  readonly caseId: string;
  readonly clientPersonId: string;
  readonly clientNumber: string;
  readonly clientName: string;
  /** The day it was paid (the run's approval). */
  readonly paidOn: string;
  readonly amountCents: number;
  readonly serviceFrom: string;
  readonly serviceTo: string;
}

/**
 * Increment 169 (S1 Fin016 r129-130, "Select Original Payment ... All Payments related to the
 * provider will listed"): the provider's paid payments a manual receivable can name. The product
 * pays a provider through maintenance (board) payments and ancillary payments; purchase payments go
 * to vendors, so they are not offered here (Q169-5). Increment 272 (ADR-014): guardianship and
 * adoption subsidy payments go to the guardian's or adoptive parent's provider record; they join this
 * list with the subsidy payment run (increment 273).
 */
@Injectable()
export class ReceivableSources {
  constructor(@Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory) {}

  async forProvider(tx: Tx, providerRefId: string, timeZone: string): Promise<OriginalPayment[]> {
    const board = await tx.db
      .select()
      .from(payment)
      .where(and(eq(payment.providerRefId, providerRefId), eq(payment.status, 'approved')))
      .orderBy(desc(payment.updatedAt))
      .limit(100);
    const ancillary = await tx.db
      .select()
      .from(ancillaryPayment)
      .where(and(eq(ancillaryPayment.providerRefId, providerRefId), eq(ancillaryPayment.status, 'paid')))
      .orderBy(desc(ancillaryPayment.updatedAt))
      .limit(100);
    const people = await this.persons.summaries(tx, [
      ...new Set([...board, ...ancillary].map((p) => p.childPersonId)),
    ]);
    const person = (id: string) => people.find((p) => p.id === id);
    const of = (
      type: OriginalPayment['type'],
      p: { id: string; caseId: string; childPersonId: string; amountCents: number; updatedAt: Date },
      serviceFrom: string,
      serviceTo: string,
    ): OriginalPayment => ({
      type,
      id: p.id,
      caseId: p.caseId,
      clientPersonId: p.childPersonId,
      clientNumber: person(p.childPersonId)?.personNumber ?? '',
      clientName: [person(p.childPersonId)?.givenName, person(p.childPersonId)?.familyName]
        .filter(Boolean)
        .join(' '),
      paidOn: localDate(p.updatedAt, timeZone),
      amountCents: p.amountCents,
      serviceFrom,
      serviceTo,
    });
    return [
      ...board.map((p) => of('foster-care', p, p.serviceFrom, p.serviceTo)),
      ...ancillary.map((p) => of('ancillary-payment', p, p.fromOn, p.toOn)),
    ].sort((a, b) => b.paidOn.localeCompare(a.paidOn));
  }

  /** The original payment named on a new receivable: one of the provider's paid payments. */
  async resolve(tx: Tx, providerRefId: string, type: string, id: string, timeZone: string) {
    const found = (await this.forProvider(tx, providerRefId, timeZone)).find(
      (p) => p.type === type && p.id === id,
    );
    if (!found) {
      const message = "Choose one of the provider's paid payments.";
      throw new ValidationError(message, [{ field: 'originalPaymentId', code: 'INVALID', message }]);
    }
    return found;
  }
}
