import { InvalidTransitionError } from '@ccwis/contracts';
import { allegationFinding, investigation } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { DOCUMENT_SUBJECTS, LEGAL_HOLDS, type LegalHolds } from '../../documents/documents.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_EVENTS, INVESTIGATION_RECORD } from '../investigation.api.js';
import {
  type InvestigationRow,
  loadInvestigation,
  participants,
  saveInvestigation,
} from './investigation.store.js';
import {
  allegationRetention,
  type MaltreatorRetention,
  refreshRetention,
  retentionByPerson,
} from './retention.js';

/** Where a completed record stands against its retention period (CPS appeal and expungement, stage 4). */
export interface RetentionState {
  readonly state: 'not-yet' | 'due' | 'held';
  readonly eligibleOn: string | null;
  /** The later report that extends retention, when held. */
  readonly heldBy: { readonly id: string; readonly reportNumber: string } | null;
  /** Increment 161: a legal hold on the case's documents suspends expungement. */
  readonly legalHold?: boolean;
  /**
   * Increment 172 (CJAMS SuperUserExpungement TC002): the allegations whose maltreator's retention
   * has ended; fewer than all is a partial expungement (the case stays, those allegations go).
   */
  readonly dueAllegationIds?: readonly string[];
  readonly partial?: boolean;
  /** Increment 191 (APX-21): the date the record became due (the earliest due allegation's date). */
  readonly dueOn?: string;
  /** Increment 191: each alleged maltreator's own retention date (live allegations only). */
  readonly maltreators?: readonly MaltreatorRetention[];
}

/** Statuses from which a record may be expunged once its retention period has ended. */
const RETAINED = ['completed', 'appeal-decided'];

/**
 * Retention review (model2.json `cps-appeal-expungement`, "Automatic expungement"): records with an
 * allegation past its retention date (decision table by finding, per maltreator: increment 172) are
 * listed for an appeal worker, unless a later report about the same people extends retention or a
 * legal hold is on the case. Nothing is removed automatically (D1-4): the worker records the
 * expungement, and the record or the allegations are flagged, never deleted.
 */
@Injectable()
export class ExpungementService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(LEGAL_HOLDS) private readonly holds: LegalHolds,
  ) {}

  /** Completed records with an allegation whose retention date has passed, each due or held. */
  review(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const today = await this.calendar.today(tx);
      const allegationDue = tx.db
        .select({ id: allegationFinding.id })
        .from(allegationFinding)
        .where(
          and(
            eq(allegationFinding.investigationId, investigation.id),
            isNull(allegationFinding.expungedAt),
            lte(allegationFinding.expungementEligibleOn, today),
          ),
        );
      const rows = await tx.db
        .select()
        .from(investigation)
        .where(
          and(
            isNull(investigation.deletedAt),
            inArray(investigation.status, RETAINED),
            isNotNull(investigation.expungementEligibleOn),
            or(lte(investigation.expungementEligibleOn, today), exists(allegationDue)),
          ),
        )
        .limit(500);
      return Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          caseNumber: row.caseNumber,
          disposition: row.disposition,
          ...(await this.retention(tx, row, today)),
        })),
      );
    });
  }

  /** The retention state of one record, for the case page. */
  async retention(tx: Tx, row: InvestigationRow, today?: string): Promise<RetentionState> {
    const caseDate = row.expungementEligibleOn;
    if (!caseDate || !RETAINED.includes(row.status))
      return { state: 'not-yet', eligibleOn: caseDate, heldBy: null };
    const on = today ?? (await this.calendar.today(tx));
    const facts = await this.intake.facts(tx, row.reportId);
    // Increment 191 (APX-21): each allegation's and maltreator's own date; the record became due on
    // the earliest due allegation's date, not the case's (latest) date.
    const live = await allegationRetention(tx, facts, row, caseDate);
    const maltreators = retentionByPerson(live, on);
    const dueRows = live.filter((a) => a.retentionOn <= on);
    const due = dueRows.map((a) => a.allegationId);
    if (!due.length) return { state: 'not-yet', eligibleOn: caseDate, heldBy: null, maltreators };
    const scope = {
      dueAllegationIds: due,
      partial: due.length < live.length,
      dueOn: dueRows.map((a) => a.retentionOn).sort()[0]!,
      maltreators,
    };
    // Increment 161 (model2.json `admin-sealing-legal-hold`: a hold suspends retention and expungement).
    if (await this.holds.subjectHeld(tx, DOCUMENT_SUBJECTS.investigation, row.id))
      return { state: 'held', eligibleOn: caseDate, heldBy: null, legalHold: true, ...scope };
    const people = (await participants(tx, row.id)).map((p) => p.personId);
    const later = await this.intake.laterReportsInvolving(tx, people, facts.receivedAt);
    const first = later[0];
    return first
      ? {
          state: 'held',
          eligibleOn: caseDate,
          heldBy: { id: first.id, reportNumber: first.reportNumber },
          ...scope,
        }
      : { state: 'due', eligibleOn: caseDate, heldBy: null, ...scope };
  }

  /**
   * Records the expungement of what is due and not held: the whole record when every allegation is
   * due, otherwise only the due allegations (CJAMS TC002 partial expungement; the case stays).
   */
  expungeForRetention(actor: ActorContext, id: string, note: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      const retention = await this.retention(tx, row);
      if (retention.state === 'not-yet')
        throw new InvalidTransitionError('The retention period for this record has not ended.');
      if (retention.legalHold)
        throw new InvalidTransitionError('A legal hold is on this case; the record is kept.');
      if (retention.state === 'held')
        throw new InvalidTransitionError(
          `Retention is extended by a later report (${retention.heldBy?.reportNumber}); the record is kept.`,
        );
      const due = [...(retention.dueAllegationIds ?? [])];
      if (due.length)
        await tx.db
          .update(allegationFinding)
          .set({ expungedAt: tx.now, updatedBy: actor.userId, updatedAt: tx.now })
          .where(
            and(eq(allegationFinding.investigationId, id), inArray(allegationFinding.allegationId, due)),
          );
      if (retention.partial) return this.partial(tx, row, due, note);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(definition, row.status, 'expunge', { userId: actor.userId, roles: caps });
      const updated = await saveInvestigation(tx, row, {
        status: plan.to,
        expungementAction: 'retention-period-ended',
      });
      await tx.audit({
        action: 'investigation.expunged',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { status: row.status },
        after: {
          status: plan.to,
          action: 'retention-period-ended',
          eligibleOn: retention.eligibleOn,
          dueOn: retention.dueOn,
          note,
        },
      });
      await tx.publish({
        name: INVESTIGATION_EVENTS.expunged,
        aggregateId: id,
        payload: { action: 'retention-period-ended' },
      });
      return updated;
    });
  }

  /** The due allegations are flagged; the case's disposition and dates follow what is left. */
  private async partial(tx: Tx, row: InvestigationRow, due: readonly string[], note: string) {
    const outcome = await refreshRetention(
      tx,
      { defs: this.defs, intake: this.intake, calendar: this.calendar },
      row,
    );
    const updated = await saveInvestigation(tx, row, {
      disposition: outcome.disposition,
      expungementEligibleOn: outcome.eligible,
      expungementRuleRef: outcome.ref,
    });
    await tx.audit({
      action: 'investigation.allegations-expunged',
      entityType: INVESTIGATION_RECORD,
      entityId: row.id,
      before: { disposition: row.disposition },
      after: { allegationIds: due, action: 'retention-period-ended', disposition: outcome.disposition, note },
    });
    await tx.publish({
      name: INVESTIGATION_EVENTS.allegationExpunged,
      aggregateId: row.id,
      payload: { allegationIds: [...due], action: 'retention-period-ended' },
    });
    return updated;
  }
}
