import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { maintenanceAdjustment, payment, paymentRun } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, type SQL } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { netCents } from './ancillary-adjustments.js';
import { monthBounds } from './months.js';
import { payeeVendors } from './vendor-lookup.js';

export interface MaintenanceFilter {
  readonly month?: string | undefined;
  /** The provider's ID (the provider product's id, CJAMS Provider ID). */
  readonly providerId?: string | undefined;
  /** The child's person number (CJAMS Client ID). */
  readonly clientId?: string | undefined;
}

/** How many approved lines a search reads at most before the person filter (a guard, not a page). */
const MAX_LINES = 2000;
type Line = typeof payment.$inferSelect;

/**
 * Increment 186 (S1 Fin012 r88-91; FD 14 image 6): the Maintenance/Subsidy Payment search and the
 * View Payment window. Finance searches approved maintenance payments by payment month, Provider ID
 * and Client ID; the result is per payee (Provider ID, name, masked tax id, mail code) and each
 * provider payment shows its Payment ID, service period, type, status, gross, offset and net. The
 * statement lists every child paid under one Payment ID. Rows of cases outside the user's
 * `finance.payment.read` scope, sealed or restricted, are left out (increment 139).
 */
@Injectable()
export class MaintenancePayables {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  search(actor: ActorContext, filter: MaintenanceFilter, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      if (!filter.month && !filter.providerId && !filter.clientId) {
        const message = 'Give a payment month, a provider ID or a client ID.';
        throw new ValidationError(message, [{ field: 'month', code: 'REQUIRED', message }]);
      }
      const where: SQL[] = [eq(payment.status, 'approved'), eq(paymentRun.type, 'maintenance')];
      if (filter.month) where.push(eq(paymentRun.periodMonth, monthBounds(filter.month).first));
      if (filter.providerId) {
        const wanted = filter.providerId.trim().toLowerCase();
        const ids = (await this.providers.list(tx))
          .filter((p) => p.externalId.toLowerCase() === wanted)
          .map((p) => p.id);
        if (!ids.length) return [];
        where.push(inArray(payment.providerRefId, ids));
      }
      const rows = await tx.db
        .select({ p: payment, paidOn: paymentRun.paidOn })
        .from(payment)
        .innerJoin(paymentRun, eq(paymentRun.id, payment.runId))
        .where(and(...where))
        .orderBy(asc(payment.serviceFrom))
        .limit(MAX_LINES);
      return this.lines(tx, rows, caps, filter.clientId);
    });
  }

  /** The View Payment window: the provider payment and every child paid under its number. */
  statement(actor: ActorContext, paymentNumber: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select({ p: payment, paidOn: paymentRun.paidOn, periodMonth: paymentRun.periodMonth })
        .from(payment)
        .innerJoin(paymentRun, eq(paymentRun.id, payment.runId))
        .where(eq(payment.paymentNumber, paymentNumber))
        .orderBy(asc(payment.serviceFrom));
      const lines = await this.lines(tx, rows, caps);
      const first = lines[0];
      if (!first) throw new NotFoundError('Payment not found');
      const sum = (k: 'amountCents' | 'offsetCents') => lines.reduce((n, l) => n + l[k], 0);
      return {
        paymentNumber,
        periodMonth: rows[0]!.periodMonth,
        providerRefId: first.providerRefId,
        providerId: first.providerId,
        providerName: first.providerName,
        payee: first.payee,
        mailCode: null,
        paymentType: 'maintenance',
        status: first.status,
        checkStatus: first.checkStatus,
        paidOn: first.paidOn,
        serviceFrom: lines.map((l) => l.serviceFrom).sort()[0],
        serviceTo: lines
          .map((l) => l.serviceTo)
          .sort()
          .at(-1),
        grossCents: sum('amountCents'),
        offsetCents: sum('offsetCents'),
        netPaidCents: sum('amountCents') - sum('offsetCents'),
        // Increment 141: the header totals are the payment's own; the count of children not shown.
        hiddenLines: rows.length - lines.length,
        lines,
      };
    });
  }

  private async lines(
    tx: Tx,
    rows: readonly { p: Line; paidOn: string | null }[],
    caps: readonly string[],
    clientId?: string,
  ) {
    const cases = await listableCases(
      this.cases,
      tx,
      caps,
      ['finance.payment.read'],
      rows.map((r) => r.p.caseId),
    );
    let visible = rows.filter((r) => cases.has(r.p.caseId));
    const children = new Map(
      (await this.persons.summaries(tx, [...new Set(visible.map((r) => r.p.childPersonId))])).map((c) => [
        c.id,
        c,
      ]),
    );
    if (clientId) {
      const wanted = clientId.trim().toLowerCase();
      visible = visible.filter((r) => children.get(r.p.childPersonId)?.personNumber.toLowerCase() === wanted);
    }
    const payments = visible.map((r) => r.p);
    const adjustments = payments.length
      ? await tx.db
          .select()
          .from(maintenanceAdjustment)
          .where(
            inArray(
              maintenanceAdjustment.paymentId,
              payments.map((p) => p.id),
            ),
          )
          .orderBy(asc(maintenanceAdjustment.createdAt))
      : [];
    const providerIds = [...new Set(payments.map((p) => p.providerRefId))];
    const payees = await payeeVendors(tx, providerIds);
    const providers = new Map<string, { externalId: string; name: string }>();
    for (const id of providerIds) providers.set(id, await this.providers.get(tx, id));
    return visible.map(({ p, paidOn }) => {
      const child = children.get(p.childPersonId);
      const own = adjustments.filter((a) => a.paymentId === p.id);
      const provider = providers.get(p.providerRefId);
      return {
        id: p.id,
        paymentNumber: p.paymentNumber,
        detailNumber: p.detailNumber,
        caseNumber: cases.get(p.caseId)?.caseNumber ?? '',
        childName: child ? `${child.givenName} ${child.familyName}` : '',
        clientId: child?.personNumber ?? '',
        childPersonId: p.childPersonId,
        providerRefId: p.providerRefId,
        providerId: provider?.externalId ?? '',
        providerName: provider?.name ?? '',
        payee: payees.get(p.providerRefId) ?? null,
        // FIN-VEN-4: the mail code waits for the product owner's answer (Minnesota SWIFT locations).
        mailCode: null,
        paymentType: 'maintenance',
        status: p.status,
        checkStatus: p.checkStatus,
        paidOn,
        serviceFrom: p.serviceFrom,
        serviceTo: p.serviceTo,
        days: p.days,
        dailyRateCents: p.dailyRateCents,
        fundingSource: p.fundingSource,
        amountCents: p.amountCents,
        offsetCents: p.offsetCents,
        netPaidCents: p.amountCents - p.offsetCents,
        netCents: netCents(p.amountCents, own),
        adjustments: own,
      };
    });
  }
}
