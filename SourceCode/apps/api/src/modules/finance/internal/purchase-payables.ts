import { paPayment, purchaseAuthorization, vendor } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { remainingCents } from './pa-payments.js';
import { maskTin } from './vendor-lookup.js';

export interface PurchaseSearch {
  /** The vendor's statewide number (CJAMS Vendor ID). */
  readonly vendorId?: string | undefined;
  /** The child's person number (CJAMS Client ID). */
  readonly clientId?: string | undefined;
}

/**
 * Accounts payable for purchase authorizations (increment 46; increment 186: S1 Fin013 r97-100, FD 14
 * images 8 and 15). Approved authorizations with their payments and what is left to pay, searched by
 * Vendor ID and Client ID. Each payment shows its Payment ID, Payment Date, type (Ancillary / Flex
 * Fund), Cost Not to Exceed (the authorization), Actual Cost (the payment), dates, status and check
 * status; the vendor's number, payee address and masked tax id feed the Payment Information window.
 */
@Injectable()
export class PurchasePayables {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  overview(actor: ActorContext, search: PurchaseSearch, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const approved = await tx.db
        .select()
        .from(purchaseAuthorization)
        .where(eq(purchaseAuthorization.status, 'approved'))
        .orderBy(desc(purchaseAuthorization.updatedAt));
      // Increment 139: cases in the user's finance.payment.read scope, not sealed or restricted.
      const cases = await listableCases(
        this.cases,
        tx,
        caps,
        ['finance.payment.read'],
        approved.map((p) => p.caseId),
      );
      let pas = approved.filter((p) => cases.has(p.caseId));
      const vendorIds = [...new Set(pas.flatMap((p) => p.vendorId ?? []))];
      const vendors = new Map(
        (vendorIds.length ? await tx.db.select().from(vendor).where(inArray(vendor.id, vendorIds)) : []).map(
          (v) => [v.id, v],
        ),
      );
      const children = new Map(
        (await this.persons.summaries(tx, [...new Set(pas.flatMap((p) => p.childPersonId ?? []))])).map(
          (c) => [c.id, c],
        ),
      );
      if (search.vendorId) {
        const wanted = search.vendorId.trim().toLowerCase();
        pas = pas.filter(
          (p) => p.vendorId && vendors.get(p.vendorId)?.vendorNumber?.toLowerCase() === wanted,
        );
      }
      if (search.clientId) {
        const wanted = search.clientId.trim().toLowerCase();
        pas = pas.filter(
          (p) => p.childPersonId && children.get(p.childPersonId)?.personNumber.toLowerCase() === wanted,
        );
      }
      const payments = pas.length
        ? await tx.db
            .select()
            .from(paPayment)
            .where(
              inArray(
                paPayment.purchaseAuthorizationId,
                pas.map((p) => p.id),
              ),
            )
            .orderBy(asc(paPayment.createdAt))
        : [];
      return pas.map((p) => {
        const own = payments.filter((x) => x.purchaseAuthorizationId === p.id);
        const v = p.vendorId ? vendors.get(p.vendorId) : undefined;
        const child = p.childPersonId ? children.get(p.childPersonId) : undefined;
        return {
          id: p.id,
          caseId: p.caseId,
          authorizationNumber: p.authorizationNumber,
          caseNumber: cases.get(p.caseId)?.caseNumber ?? '',
          clientId: child?.personNumber ?? null,
          clientName: child ? `${child.givenName} ${child.familyName}` : null,
          vendor: p.vendor,
          payee: v
            ? {
                vendorId: v.id,
                vendorNumber: v.vendorNumber,
                tinMasked: maskTin(v.tinLast4),
                tinType: v.tinType,
                address: v.address,
              }
            : null,
          mailCode: null,
          service: p.service,
          amountCents: p.amountCents,
          // Increment 168 (FD 14 image 8): the authorization's dates and fiscal category.
          startOn: p.startOn,
          endOn: p.endOn,
          fiscalCategory: p.fiscalCategory,
          remainingCents: remainingCents(p.amountCents, own),
          payments: own.map((x) => ({
            ...x,
            paymentType: 'flex-fund',
            costNotToExceedCents: p.amountCents,
            actualCostCents: x.amountCents,
          })),
        };
      });
    });
  }
}
