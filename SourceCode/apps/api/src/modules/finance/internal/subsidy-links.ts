import { subsidyAgreement, subsidySuspension } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  type LinkBrokenFacts,
  type PlacementDateSource,
  REMOVAL_LISTENER_BINDING,
  type RemovalFacts,
  type RemovalListenerBinding,
  SERVICE_CASE_RECORD,
  type SubsidyAgreementFact,
} from '../../casework/casework.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { readSubsidyParameters } from './subsidy-parameters.js';
import { SubsidyReviewSchedule } from './subsidy-review-schedule.js';
import {
  autoSuspensionStart,
  placementOverlapsSubsidy,
  type SubsidyAgreementStatus,
} from './subsidy-rates.js';

type AgreementRow = typeof subsidyAgreement.$inferSelect;
/** Statuses of an agreement that is open (one per child and program; the unique index). */
const OPEN = ['incomplete', 'review', 'approved'] as const;
/** The system reason of an automatic suspension (code table `subsidy-suspension-reason`, GAP4-7). */
export const SYSTEM_SUSPENSION_REASON = 'child-entered-out-of-home-care';

/**
 * Increment 272 (ADR-014; decision Q1): what other modules read from the guardianship and adoption
 * subsidy agreements (increment 285 removed the earlier assistance agreements):
 * - the placement date guards (S-GAP r94: the exit is not after the agreement start; GAP4-4, GAP4-42
 *   with Q11: a new placement may not start on a day an approved agreement pays unless an APPROVED
 *   suspension covers it);
 * - Break the Link's "Date agreement signed" (ADP-29, ADP4-23): parent 1's signature date;
 * - the IV-E assistance worksheets' signer dates (IVE-AA-16);
 * - the agreement following the child to the adoption case when the link is broken (increment 29);
 * - the system suspension when the child re-enters care (GAP4-7: removal + `auto-suspend-after-days`).
 * Finance: second human review required.
 */
@Injectable()
export class SubsidyLinks implements PlacementDateSource, OnModuleInit {
  constructor(
    @Inject(REMOVAL_LISTENER_BINDING) private readonly casework: RemovalListenerBinding,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(TIMERS) private readonly timers: Timers,
    private readonly reviewSchedule: SubsidyReviewSchedule,
  ) {}

  onModuleInit(): void {
    this.casework.addPlacementDateSource?.(this);
    this.casework.addAdoptionLinkListener({ linkBroken: (tx, facts) => this.followChild(tx, facts) });
    this.casework.addRemovalListener({ removalApproved: (tx, facts) => this.suspendOnReentry(tx, facts) });
  }

  private agreementsOf(tx: Tx, childPersonIds: readonly string[], statuses?: readonly string[]) {
    return tx.db
      .select()
      .from(subsidyAgreement)
      .where(
        and(
          inArray(subsidyAgreement.childPersonId, [...childPersonIds]),
          statuses ? inArray(subsidyAgreement.status, [...statuses]) : undefined,
        ),
      )
      .orderBy(desc(subsidyAgreement.createdAt));
  }

  async placementDates(tx: Tx, childPersonId: string) {
    const rows = await this.agreementsOf(tx, [childPersonId], ['review', 'approved']);
    const starts = rows.flatMap((r) => (r.startOn ? [r.startOn] : [])).sort();
    const adoption = rows.find((r) => r.program === 'adoption');
    return {
      agreementStartOn: starts.at(-1) ?? null,
      // Break the Link's Date Agreement Signed is parent 1's signature date (ADP4-23; gap analysis 283).
      agreementSignedOn: adoption?.signer1SignedOn ?? null,
    };
  }

  async placementOverlap(tx: Tx, childPersonId: string, startOn: string) {
    const rows = await this.agreementsOf(tx, [childPersonId], ['approved']);
    for (const a of rows) {
      const suspensions = await tx.db
        .select({
          approvedFromOn: subsidySuspension.approvedFromOn,
          approvedToOn: subsidySuspension.approvedToOn,
        })
        .from(subsidySuspension)
        .where(eq(subsidySuspension.agreementId, a.id));
      const agreement = { ...a, status: a.status as SubsidyAgreementStatus };
      if (placementOverlapsSubsidy(startOn, agreement, suspensions))
        return { agreementId: a.id, program: a.program as SubsidyAgreementFact['program'] };
    }
    return null;
  }

  async subsidyAgreements(tx: Tx, childPersonIds: readonly string[]): Promise<SubsidyAgreementFact[]> {
    if (childPersonIds.length === 0) return [];
    return (await this.agreementsOf(tx, childPersonIds)).map(fact);
  }

  /**
   * Break the link (increment 29; increment 283: when the worker creates the adoption case, D11): the
   * open adoption subsidy agreement, with all its data, follows the child to the
   * confidential adoption case and the new person record, remembering the case it came from; its
   * rate periods, reviews, suspensions and changes follow through the agreement. The audit entry sits
   * on the new case only.
   */
  private async followChild(tx: Tx, facts: LinkBrokenFacts): Promise<void> {
    const moved = await tx.db
      .update(subsidyAgreement)
      .set({
        caseId: facts.toCaseId,
        childPersonId: facts.toChildPersonId,
        originCaseId: facts.fromCaseId,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(
        and(
          eq(subsidyAgreement.caseId, facts.fromCaseId),
          eq(subsidyAgreement.childPersonId, facts.fromChildPersonId),
          eq(subsidyAgreement.program, 'adoption'),
          inArray(subsidyAgreement.status, [...OPEN]),
        ),
      )
      .returning({ id: subsidyAgreement.id });
    for (const m of moved) {
      // Increment 283 (with 277): the annual review's work-list timer stays with the foster care case's
      // family worker: it is satisfied there and rescheduled on the adoption case.
      await this.timers.satisfy(tx, facts.fromCaseId, `subsidy-review:${m.id}`);
      await this.reviewSchedule.reschedule(tx, m.id);
      await tx.audit({
        action: 'finance.agreement-moved-to-adoption-case',
        entityType: SERVICE_CASE_RECORD,
        entityId: facts.toCaseId,
        after: { agreementId: m.id },
      });
    }
  }

  /**
   * GAP4-7, GAP4-42: an approved removal of a child with an agreement in effect suspends it from the
   * removal date + `auto-suspend-after-days`. The system suspension is approved as it is created (the
   * video shows it APPROVED; ADR-014), once per removal and agreement.
   */
  private async suspendOnReentry(tx: Tx, facts: RemovalFacts): Promise<void> {
    const agreements = await this.agreementsOf(tx, [facts.childPersonId], ['approved']);
    if (agreements.length === 0) return;
    const params = await readSubsidyParameters(this.defs, tx);
    // The removal day in the agency's time zone (a UTC date is a day ahead in the evening).
    const removedOn = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
      facts.removedAt,
    );
    const fromOn = autoSuspensionStart(removedOn, params);
    for (const a of agreements) {
      const [already] = await tx.db
        .select({ id: subsidySuspension.id })
        .from(subsidySuspension)
        .where(
          and(eq(subsidySuspension.agreementId, a.id), eq(subsidySuspension.removalId, facts.removalId)),
        );
      if (already) continue;
      const [row] = await tx.db
        .insert(subsidySuspension)
        .values({
          agencyId: tx.actor.agencyId,
          agreementId: a.id,
          reason: SYSTEM_SUSPENSION_REASON,
          fromOn,
          approvedFromOn: fromOn,
          notes: 'System generated suspension',
          source: 'system',
          removalId: facts.removalId,
          status: 'approved',
          workflowVersion: 1,
          decidedAt: tx.now,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        })
        .returning({ id: subsidySuspension.id });
      await tx.audit({
        action: 'finance.subsidy-suspended',
        entityType: SERVICE_CASE_RECORD,
        entityId: a.caseId,
        after: {
          agreementId: a.id,
          suspensionId: row!.id,
          fromOn,
          source: 'system',
          removalId: facts.removalId,
        },
      });
    }
  }
}

function fact(r: AgreementRow): SubsidyAgreementFact {
  return {
    id: r.id,
    caseId: r.caseId,
    childPersonId: r.childPersonId,
    program: r.program as SubsidyAgreementFact['program'],
    agreementType: r.agreementType,
    status: r.status,
    startOn: r.startOn,
    endOn: r.endOn,
    singleParent: r.singleParent,
    signer1SignedOn: r.signer1SignedOn,
    signer2SignedOn: r.signer2SignedOn,
    directorSignedOn: r.directorSignedOn,
  };
}
