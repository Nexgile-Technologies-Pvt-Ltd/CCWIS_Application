import { purchaseAuthorization, vendor } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { PA_WORKFLOW, PurchaseDecisions } from './purchase-decisions.js';
import { canDecideLevel, levelStatus } from './purchase-levels.js';

/** Increment 238: the finance sub-tabs and the chain level each lists. */
export const PURCHASE_STAGES = { funding: 'fiscal', payment: 'payment' } as const;
export type PurchaseStage = keyof typeof PURCHASE_STAGES;
/** Whose data scope limits each list: the level's approver permission. */
const SCOPE: Record<PurchaseStage, string> = {
  funding: 'finance.pa.approve-fiscal',
  payment: 'finance.payment.approve',
};

/**
 * Increment 238 (OOH-44): the finance staff's "Funding approval" and "Payment approval" sub-tabs —
 * the purchase authorizations waiting at that level, in the user's data scope, with what the
 * redirect step shows (case, vendor, dates, cost, fiscal category, justification and notes) and
 * whether this user may decide it (sent to them or to everyone, not their own, no earlier level).
 */
@Injectable()
export class PurchaseApprovalLists {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly decisions: PurchaseDecisions,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  list(actor: ActorContext, stage: PurchaseStage, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const level = PURCHASE_STAGES[stage];
      const waiting = (
        await tx.db
          .select()
          .from(purchaseAuthorization)
          .where(eq(purchaseAuthorization.status, 'submitted'))
          .orderBy(asc(purchaseAuthorization.updatedAt))
      ).filter((r) => r.levels[r.approvedLevels] === level);
      const cases = await listableCases(
        this.cases,
        tx,
        caps,
        [SCOPE[stage]],
        waiting.map((r) => r.caseId),
      );
      const rows = waiting.filter((r) => cases.has(r.caseId));
      const vendorIds = [...new Set(rows.flatMap((r) => r.vendorId ?? []))];
      const numbers = new Map(
        (vendorIds.length
          ? await tx.db
              .select({ id: vendor.id, vendorNumber: vendor.vendorNumber })
              .from(vendor)
              .where(inArray(vendor.id, vendorIds))
          : []
        ).map((v) => [v.id, v.vendorNumber]),
      );
      const names = await this.users.names(tx, [
        ...new Set(rows.flatMap((r) => [r.submittedBy ?? r.createdBy, r.assignedTo ?? '']).filter(Boolean)),
      ]);
      const out = [];
      for (const r of rows) {
        const definition = await this.defs.workflowAt(tx, PA_WORKFLOW, r.workflowVersion);
        out.push({
          id: r.id,
          caseId: r.caseId,
          caseNumber: cases.get(r.caseId)?.caseNumber ?? '',
          authorizationNumber: r.authorizationNumber,
          vendor: r.vendor,
          vendorNumber: (r.vendorId && numbers.get(r.vendorId)) || null,
          service: r.service,
          amountCents: r.amountCents,
          startOn: r.startOn,
          endOn: r.endOn,
          fiscalCategory: r.fiscalCategory,
          paymentMethod: r.paymentMethod,
          justification: r.justification,
          supervisorNote: r.supervisorNote,
          requestedBy: names[r.submittedBy ?? r.createdBy] ?? null,
          assignedTo: r.assignedTo,
          assignedToName: r.assignedTo ? (names[r.assignedTo] ?? null) : null,
          statusLabel: await this.decisions.statusLabel(tx, r),
          fundingStatus: levelStatus(r, 'fiscal'),
          paymentStatus: levelStatus(r, 'payment'),
          canDecide: canDecideLevel(definition, r, actor.userId, caps, null),
        });
      }
      return out;
    });
  }
}
