import { InvalidTransitionError } from '@ccwis/contracts';
import { receivable, receivablePaymentPlan, receivableTransaction } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { localDate } from './months.js';
import { overpaymentRow, writeOffHistory } from './receivable-overpayments.js';
import { ReceivableSources } from './receivable-sources.js';
import { payeeVendors } from './vendor-lookup.js';
import { loadReceivable, RECEIVABLE_RECORD } from './receivables.js';

type Row = typeof receivable.$inferSelect;

/**
 * Increment 169 (S1 Fin016–Fin022, FD 14 image 2 "Accounts Receivable"): receivables by provider. The
 * provider search shows each provider's total overpayments, total balance due and the amount pending
 * approval; the provider page has the summary (balances by receivable type), the provider's
 * overpayments with client, date identified, aging, A/R and collection status and write-off
 * status, the collection history, the write-off history and the payment plans. A receivable tied to a
 * case shows only when the case is listable for `finance.payment.read` (increment 139).
 */
@Injectable()
export class ReceivableAccounts {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly sources: ReceivableSources,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
  ) {}

  /** S1 r143: Provider ID, Provider Name, Total Overpayments, Total Balance Due, Pending Approval. */
  providerList(actor: ActorContext, search: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const rows = await this.visible(tx, caps, await tx.db.select().from(receivable));
      const providers = await this.providers.list(tx);
      const term = search.trim().toLowerCase();
      const listed = providers
        .filter((p) => rows.some((r) => r.providerRefId === p.id))
        .filter((p) => !term || p.name.toLowerCase().includes(term) || p.externalId.toLowerCase() === term);
      // Increment 187 (S1 r143, FIN-AR-2): the masked tax id; the mail code waits for FIN-VEN-4.
      const payees = await payeeVendors(
        tx,
        listed.map((p) => p.id),
      );
      return listed
        .map((p) => ({
          providerRefId: p.id,
          externalId: p.externalId,
          name: p.name,
          tinMasked: payees.get(p.id)?.tinMasked ?? null,
          mailCode: null,
          ...totals(rows, p.id),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  provider(actor: ActorContext, providerRefId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const provider = await this.providers.get(tx, providerRefId);
      const rows = await this.visible(
        tx,
        caps,
        await tx.db
          .select()
          .from(receivable)
          .where(eq(receivable.providerRefId, providerRefId))
          .orderBy(desc(receivable.createdAt)),
      );
      const ids = rows.map((r) => r.id);
      const entries = ids.length
        ? await tx.db
            .select()
            .from(receivableTransaction)
            .where(inArray(receivableTransaction.receivableId, ids))
            .orderBy(asc(receivableTransaction.createdAt))
        : [];
      const plans = ids.length
        ? await tx.db
            .select()
            .from(receivablePaymentPlan)
            .where(inArray(receivablePaymentPlan.receivableId, ids))
            .orderBy(desc(receivablePaymentPlan.createdAt))
        : [];
      const today = localDate(tx.now, await this.calendar.timeZone(tx));
      const people = await this.persons.summaries(tx, [
        ...new Set(rows.flatMap((r) => (r.clientPersonId ? [r.clientPersonId] : []))),
      ]);
      const users = await this.users.names(tx, [
        ...new Set(
          [
            ...entries.flatMap((e) => [e.submittedBy, e.decidedBy, e.createdBy]),
            ...plans.map((p) => p.createdBy),
          ].filter((id): id is string => Boolean(id)),
        ),
      ]);
      const client = (id: string | null) => people.find((p) => p.id === id);
      const overpayments = rows.map((r) => {
        const c = client(r.clientPersonId);
        return {
          ...overpaymentRow(r, entries, today),
          clientNumber: c?.personNumber ?? null,
          clientName: c ? `${c.givenName} ${c.familyName}` : null,
        };
      });
      return {
        provider: {
          id: provider.id,
          externalId: provider.externalId,
          name: provider.name,
          county: provider.county,
        },
        // Increment 187 (FD 14 image 2 Provider Information, FIN-AR-4).
        information: await this.information(tx, provider),
        summary: { ...totals(rows, providerRefId), byType: byType(rows) },
        overpayments,
        // FIN-AR-15 (S1 r177 View Receipt): each overpayment's receipts and offsets, newest first.
        collections: [...entries].reverse().map((e) => ({
          ...e,
          receivableNumber: rows.find((r) => r.id === e.receivableId)?.receivableNumber ?? null,
          enteredBy: users[e.createdBy] ?? null,
        })),
        writeOffs: writeOffHistory(entries, users),
        paymentPlans: plans.map((p) => ({ ...p, enteredBy: users[p.createdBy] ?? null })),
      };
    });
  }

  /** S1 r129: the provider's paid payments a new receivable can name. */
  originalPayments(actor: ActorContext, providerRefId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const all = await this.sources.forProvider(
        tx,
        (await this.providers.get(tx, providerRefId)).id,
        await this.calendar.timeZone(tx),
      );
      // Increment 139's rule: only payments of cases listable for finance.payment.read.
      const shown = await listableCases(
        this.cases,
        tx,
        caps,
        ['finance.payment.read'],
        all.map((p) => p.caseId),
      );
      return all.filter((p) => shown.has(p.caseId));
    });
  }

  /** FD 14 image 16 (Collection Status*, Collection Status Date, UPDATE OVERPAYMENTS). */
  setCollectionStatus(actor: ActorContext, id: string, collectionStatus: string) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReceivable(tx, id);
      if (['returned', 'cancelled'].includes(row.status))
        throw new InvalidTransitionError('This receivable is closed.');
      await assertCodes(tx, this.codes, [
        { field: 'collectionStatus', table: 'collection-status', value: collectionStatus },
      ]);
      const on = localDate(tx.now, await this.calendar.timeZone(tx));
      await tx.db
        .update(receivable)
        .set({ collectionStatus, collectionStatusOn: on, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(receivable.id, id));
      await tx.audit({
        action: 'finance.receivable-collection-status',
        entityType: RECEIVABLE_RECORD,
        entityId: id,
        before: { collectionStatus: row.collectionStatus },
        after: { collectionStatus, collectionStatusOn: on },
      });
      return { id, collectionStatus, collectionStatusOn: on };
    });
  }

  /**
   * FD 14 image 2: tax id (masked, the audited reveal) and type, mail code, current placements,
   * payment address and provider category from the linked vendor; phones and fax are not in the
   * provider read model (Q187-5).
   */
  private async information(tx: Tx, provider: { id: string; address: string | null }) {
    const payee = (await payeeVendors(tx, [provider.id])).get(provider.id) ?? null;
    const now = tx.now;
    const current = (await this.cases.placementsOverlapping(tx, now, new Date(now.getTime() + 1))).filter(
      (p) => p.providerId === provider.id,
    ).length;
    return {
      payee,
      mailCode: null,
      currentPlacements: current,
      paymentAddress: payee?.address ?? provider.address,
      categories: payee?.categories ?? [],
      homePhone: null,
      workPhone: null,
      extension: null,
      fax: null,
    };
  }

  private async visible(tx: Tx, caps: readonly string[], all: Row[]): Promise<Row[]> {
    const shown = await listableCases(
      this.cases,
      tx,
      caps,
      ['finance.payment.read'],
      all.map((r) => r.caseId),
    );
    return all.filter((r) => !r.caseId || shown.has(r.caseId));
  }
}

const ESTABLISHED = new Set(['open', 'collected', 'written-off']);

function totals(rows: readonly Row[], providerRefId: string) {
  const own = rows.filter((r) => r.providerRefId === providerRefId);
  return {
    totalOverpaymentCents: own
      .filter((r) => ESTABLISHED.has(r.status))
      .reduce((n, r) => n + r.originalCents, 0),
    totalBalanceCents: own.filter((r) => r.status === 'open').reduce((n, r) => n + r.balanceCents, 0),
    pendingApprovalCents: own
      .filter((r) => r.status === 'submitted' || r.status === 'pending')
      .reduce((n, r) => n + r.originalCents, 0),
  };
}

/** FD 14 image 2 "Receivables by Receivable Type": the open balance by the original payment's type. */
function byType(rows: readonly Row[]) {
  const out = new Map<string, number>();
  for (const r of rows.filter((x) => x.status === 'open')) {
    const type = r.originalPaymentType ?? (r.source === 'run-shortfall' ? 'run-shortfall' : 'not-linked');
    out.set(type, (out.get(type) ?? 0) + r.balanceCents);
  }
  return [...out].map(([type, balanceCents]) => ({ type, balanceCents }));
}
