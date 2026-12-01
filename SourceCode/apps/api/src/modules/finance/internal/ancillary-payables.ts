import { ancillaryAdjustment, ancillaryPayment, vendor } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, or, type SQL } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import { netCents } from './ancillary-adjustments.js';
import { payeeVendors } from './vendor-lookup.js';
import { Vendors } from './vendors.js';

export interface AncillarySearch {
  /** The payment's or an adjustment's Payment ID. */
  readonly paymentId?: string | undefined;
  /** FEIN/Tax ID of the payee's vendor record (matched by its hash, never decrypted). */
  readonly tin?: string | undefined;
  /** The provider's ID or the vendor's statewide number. */
  readonly vendorId?: string | undefined;
  readonly vendorName?: string | undefined;
  readonly clientId?: string | undefined;
  readonly clientName?: string | undefined;
  readonly page?: number | undefined;
}

export const ANCILLARY_PAGE_SIZE = 50;
/** Candidate rows read before the person filters and paging (a guard, not a page). */
const MAX_ROWS = 2000;

/**
 * Increment 186 (S1 Fin014 r106-107, Fin015 r120; FD 14 image 11): the Ancillary Payment Adjustment
 * search by Payment ID, FEIN/Tax ID, Vendor ID, Vendor Name, Client ID and Client Name, paged
 * instead of the latest 200. Each paid payment shows its Payment ID, client, payee and check status;
 * each adjustment its Adjustment Payment ID, payment date, status and the Manual flag, and the
 * pending approval a finance supervisor decides on the row. Scope as increment 139.
 */
@Injectable()
export class AncillaryPayables {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly vendors: Vendors,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
  ) {}

  paid(actor: ActorContext, search: AncillarySearch, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const where: SQL[] = [eq(ancillaryPayment.status, 'paid')];
      const all = await this.providers.list(tx);
      let providerIds: string[] | null = null;
      const narrow = (ids: string[]) => {
        providerIds = providerIds ? providerIds.filter((id) => ids.includes(id)) : ids;
      };
      if (search.vendorId) {
        const wanted = search.vendorId.trim().toLowerCase();
        const byNumber = await tx.db
          .select({ providerRefId: vendor.providerRefId, number: vendor.vendorNumber })
          .from(vendor);
        narrow([
          ...all.filter((p) => p.externalId.toLowerCase() === wanted).map((p) => p.id),
          ...byNumber.filter((v) => v.number?.toLowerCase() === wanted).flatMap((v) => v.providerRefId ?? []),
        ]);
      }
      if (search.vendorName) {
        const wanted = search.vendorName.trim().toLowerCase();
        narrow(all.filter((p) => p.name.toLowerCase().includes(wanted)).map((p) => p.id));
      }
      if (search.tin) {
        const rows = await tx.db
          .select({ providerRefId: vendor.providerRefId })
          .from(vendor)
          .where(eq(vendor.tinHash, this.vendors.tinHashOf(search.tin.replace(/\D/g, ''))));
        narrow(rows.flatMap((r) => r.providerRefId ?? []));
      }
      if (providerIds !== null) {
        if (!(providerIds as string[]).length) return this.page([], search.page);
        where.push(inArray(ancillaryPayment.providerRefId, providerIds));
      }
      if (search.paymentId) {
        const number = search.paymentId.trim().toUpperCase();
        const adjusted = await tx.db
          .select({ id: ancillaryAdjustment.ancillaryPaymentId })
          .from(ancillaryAdjustment)
          .where(eq(ancillaryAdjustment.paymentNumber, number));
        const ids = adjusted.map((a) => a.id);
        where.push(
          ids.length
            ? or(eq(ancillaryPayment.paymentNumber, number), inArray(ancillaryPayment.id, ids))!
            : eq(ancillaryPayment.paymentNumber, number),
        );
      }
      const candidates = await tx.db
        .select()
        .from(ancillaryPayment)
        .where(and(...where))
        .orderBy(desc(ancillaryPayment.updatedAt))
        .limit(MAX_ROWS);
      const cases = await listableCases(
        this.cases,
        tx,
        caps,
        ['finance.payment.read'],
        candidates.map((r) => r.caseId),
      );
      let rows = candidates.filter((r) => cases.has(r.caseId));
      const children = new Map(
        (await this.persons.summaries(tx, [...new Set(rows.map((r) => r.childPersonId))])).map((c) => [
          c.id,
          c,
        ]),
      );
      const nameOf = (id: string) => {
        const c = children.get(id);
        return c ? `${c.givenName} ${c.familyName}` : '';
      };
      if (search.clientId) {
        const wanted = search.clientId.trim().toLowerCase();
        rows = rows.filter((r) => children.get(r.childPersonId)?.personNumber.toLowerCase() === wanted);
      }
      if (search.clientName) {
        const wanted = search.clientName.trim().toLowerCase();
        rows = rows.filter((r) => nameOf(r.childPersonId).toLowerCase().includes(wanted));
      }
      const page = Math.max(1, search.page ?? 1);
      const shown = rows.slice((page - 1) * ANCILLARY_PAGE_SIZE, page * ANCILLARY_PAGE_SIZE);
      const adjustments = shown.length
        ? await tx.db
            .select()
            .from(ancillaryAdjustment)
            .where(
              inArray(
                ancillaryAdjustment.ancillaryPaymentId,
                shown.map((r) => r.id),
              ),
            )
            .orderBy(asc(ancillaryAdjustment.createdAt))
        : [];
      const payees = await payeeVendors(tx, [...new Set(shown.map((r) => r.providerRefId))]);
      const providers = new Map(all.map((p) => [p.id, p]));
      const items = [];
      for (const r of shown) {
        const own = [];
        for (const a of adjustments.filter((x) => x.ancillaryPaymentId === r.id))
          own.push({
            ...a,
            pendingApproval: a.status === 'submitted' ? await this.approvals.pendingFor(tx, a.id) : null,
          });
        items.push({
          id: r.id,
          paymentNumber: r.paymentNumber,
          caseNumber: cases.get(r.caseId)?.caseNumber ?? '',
          clientId: children.get(r.childPersonId)?.personNumber ?? '',
          childPersonId: r.childPersonId,
          clientName: nameOf(r.childPersonId),
          providerRefId: r.providerRefId,
          providerId: providers.get(r.providerRefId)?.externalId ?? '',
          providerName: providers.get(r.providerRefId)?.name ?? '',
          payee: payees.get(r.providerRefId) ?? null,
          mailCode: null,
          paymentType: r.paymentType,
          fromOn: r.fromOn,
          toOn: r.toOn,
          paidOn: r.paidOn,
          checkStatus: r.checkStatus,
          amountCents: r.amountCents,
          offsetCents: r.offsetCents,
          netCents: netCents(r.amountCents, own),
          adjustments: own,
        });
      }
      return { items, total: rows.length, page, pageSize: ANCILLARY_PAGE_SIZE };
    });
  }

  private page(items: never[], page: number | undefined) {
    return { items, total: 0, page: Math.max(1, page ?? 1), pageSize: ANCILLARY_PAGE_SIZE };
  }
}
