import {
  ancillaryAdjustment,
  ancillaryPayment,
  maintenanceAdjustment,
  paPayment,
  payment,
  paymentRun,
  purchaseAuthorization,
  subsidyPayment,
  vendor,
} from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';

/** FD 14 image 12 Payment Type (code table `finance-payment-type`). */
export type PaymentKind = 'maintenance' | 'subsidy' | 'ancillary' | 'flex-fund' | 'adjustment';

/** One paid payment as the client and provider payment histories list it. */
export interface HistoryRow {
  readonly key: string;
  /** Payment ID (null for payments the product does not number: subsidy, maintenance adjustments). */
  readonly paymentNumber: string | null;
  /** Payment Detail ID of a maintenance line. */
  readonly detailNumber: string | null;
  readonly paymentType: PaymentKind;
  /** Category Code: the purchase's fiscal category; board and ancillary payments have none. */
  readonly categoryCode: string | null;
  readonly paymentDate: string | null;
  readonly status: string;
  readonly checkStatus: string | null;
  readonly payee: string;
  readonly providerRefId: string | null;
  readonly caseId: string;
  readonly childPersonId: string | null;
  readonly serviceFrom: string | null;
  readonly serviceTo: string | null;
  readonly totalCents: number;
  /** Maintenance lines: the funding source and the setting's line id (allocation history). */
  readonly fundingSource: string | null;
  readonly placementValidationId: string | null;
}

/** Who the history is for: a child (Client Payment History) or a payee (Provider Payment History). */
export type HistorySubject = { readonly personId: string } | { readonly providerRefId: string };

/**
 * Increment 187 (FD 14 images 12 and 2, FIN-PAY-18 and FIN-PAY-21): every paid payment of a child or
 * to a provider, across maintenance, subsidy, ancillary, flex-fund (purchase) payments and
 * adjustments. Each source table is read through its own columns; the case scope rule is applied by
 * the caller.
 */
@Injectable()
export class PaymentHistory {
  constructor(@Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory) {}

  async rows(tx: Tx, subject: HistorySubject): Promise<HistoryRow[]> {
    const names = new Map((await this.providers.list(tx)).map((p) => [p.id, p.name]));
    const payee = (id: string) => names.get(id) ?? 'Unknown provider';
    const personId = 'personId' in subject ? subject.personId : null;
    const providerId = 'providerRefId' in subject ? subject.providerRefId : null;
    const byChild = personId !== null;
    const who = (t: { childPersonId: AnyPgColumn; providerRefId: AnyPgColumn }): SQL =>
      personId !== null ? eq(t.childPersonId, personId) : eq(t.providerRefId, providerId!);
    const out: HistoryRow[] = [];
    const base = {
      categoryCode: null,
      detailNumber: null,
      checkStatus: null,
      fundingSource: null,
      placementValidationId: null,
    };

    for (const { p, paidOn } of await tx.db
      .select({ p: payment, paidOn: paymentRun.paidOn })
      .from(payment)
      .innerJoin(paymentRun, eq(paymentRun.id, payment.runId))
      .where(and(eq(payment.status, 'approved'), who(payment))))
      out.push({
        ...base,
        key: `m-${p.id}`,
        paymentNumber: p.paymentNumber,
        detailNumber: p.detailNumber,
        paymentType: 'maintenance',
        paymentDate: paidOn,
        status: 'paid',
        checkStatus: p.checkStatus,
        payee: payee(p.providerRefId),
        providerRefId: p.providerRefId,
        caseId: p.caseId,
        childPersonId: p.childPersonId,
        serviceFrom: p.serviceFrom,
        serviceTo: p.serviceTo,
        totalCents: p.amountCents - p.offsetCents,
        fundingSource: p.fundingSource,
        placementValidationId: p.validationId,
      });

    for (const { a, paidOn } of await tx.db
      .select({ a: maintenanceAdjustment, paidOn: paymentRun.paidOn })
      .from(maintenanceAdjustment)
      .innerJoin(paymentRun, eq(paymentRun.id, maintenanceAdjustment.runId))
      .where(and(eq(maintenanceAdjustment.status, 'settled'), who(maintenanceAdjustment))))
      out.push({
        ...base,
        key: `ma-${a.id}`,
        paymentNumber: null,
        paymentType: 'adjustment',
        paymentDate: paidOn,
        status: 'paid',
        payee: payee(a.providerRefId),
        providerRefId: a.providerRefId,
        caseId: a.caseId,
        childPersonId: a.childPersonId,
        serviceFrom: a.serviceFrom,
        serviceTo: a.serviceTo,
        totalCents: a.amountCents,
        fundingSource: a.fundingSource,
      });

    // Increment 273 (ADR-014): guardianship and adoption subsidy lines of approved runs.
    for (const { s, paidOn } of await tx.db
      .select({ s: subsidyPayment, paidOn: paymentRun.paidOn })
      .from(subsidyPayment)
      .innerJoin(paymentRun, eq(paymentRun.id, subsidyPayment.runId))
      .where(and(eq(subsidyPayment.status, 'approved'), who(subsidyPayment))))
      out.push({
        ...base,
        key: `sp-${s.id}`,
        paymentNumber: s.paymentNumber,
        detailNumber: s.detailNumber,
        paymentType: 'subsidy',
        paymentDate: paidOn,
        status: 'paid',
        payee: payee(s.providerRefId),
        providerRefId: s.providerRefId,
        caseId: s.caseId,
        childPersonId: s.childPersonId,
        serviceFrom: s.serviceFrom,
        serviceTo: s.serviceTo,
        totalCents: s.amountCents,
        fundingSource: s.fundingSource,
      });

    const expenses = await tx.db
      .select()
      .from(ancillaryPayment)
      .where(and(eq(ancillaryPayment.status, 'paid'), who(ancillaryPayment)));
    for (const x of expenses)
      out.push({
        ...base,
        key: `a-${x.id}`,
        paymentNumber: x.paymentNumber,
        paymentType: 'ancillary',
        paymentDate: x.paidOn,
        status: 'paid',
        checkStatus: x.checkStatus,
        payee: payee(x.providerRefId),
        providerRefId: x.providerRefId,
        caseId: x.caseId,
        childPersonId: x.childPersonId,
        serviceFrom: x.fromOn,
        serviceTo: x.toOn,
        totalCents: x.amountCents - x.offsetCents,
      });
    const childOf = new Map(expenses.map((x) => [x.id, x.childPersonId]));
    const adjustmentWhere = byChild
      ? expenses.length
        ? inArray(
            ancillaryAdjustment.ancillaryPaymentId,
            expenses.map((x) => x.id),
          )
        : null
      : eq(ancillaryAdjustment.providerRefId, providerId!);
    if (adjustmentWhere)
      for (const a of await tx.db
        .select()
        .from(ancillaryAdjustment)
        .where(and(eq(ancillaryAdjustment.status, 'settled'), adjustmentWhere)))
        out.push({
          ...base,
          key: `aa-${a.id}`,
          paymentNumber: a.paymentNumber,
          paymentType: 'adjustment',
          paymentDate: a.paidOn,
          status: 'paid',
          payee: payee(a.providerRefId),
          providerRefId: a.providerRefId,
          caseId: a.caseId,
          childPersonId: childOf.get(a.ancillaryPaymentId) ?? null,
          serviceFrom: a.serviceFrom,
          serviceTo: a.serviceTo,
          totalCents: a.amountCents,
        });

    // Flex-fund (purchase) payments: the child of the authorization, or the vendor linked to the provider.
    const purchaseWhere = byChild
      ? eq(purchaseAuthorization.childPersonId, personId!)
      : eq(vendor.providerRefId, providerId!);
    for (const { x, pa } of await tx.db
      .select({ x: paPayment, pa: purchaseAuthorization })
      .from(paPayment)
      .innerJoin(purchaseAuthorization, eq(purchaseAuthorization.id, paPayment.purchaseAuthorizationId))
      .leftJoin(vendor, eq(vendor.id, paPayment.vendorId))
      .where(and(eq(paPayment.status, 'paid'), purchaseWhere)))
      out.push({
        ...base,
        key: `p-${x.id}`,
        paymentNumber: x.paymentNumber,
        paymentType: 'flex-fund',
        categoryCode: pa.fiscalCategory,
        paymentDate: x.paidOn,
        status: 'paid',
        checkStatus: x.checkStatus,
        payee: x.vendor,
        providerRefId: providerId,
        caseId: x.caseId,
        childPersonId: pa.childPersonId,
        serviceFrom: x.serviceOn,
        serviceTo: x.serviceOn,
        totalCents: x.amountCents,
      });
    return out.sort((a, b) => (b.paymentDate ?? '').localeCompare(a.paymentDate ?? ''));
  }
}
