import { ForbiddenError, InvalidTransitionError } from '@ccwis/contracts';
import { appeal } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { INVESTIGATION_EVENTS, INVESTIGATION_RECORD } from '../investigation.api.js';
import { appealsOf } from './allegation-appeal-view.js';
import { addHours, hoursFor, startCaseTimer } from './case-timers.js';
import {
  assertCanSee,
  findings,
  type InvestigationRow,
  loadInvestigation,
  saveInvestigation,
} from './investigation.store.js';
import { FINDING_ORDER } from './retention.js';

/**
 * Appeal assignment and closing (CPS-IR stages 11–12). The appeal of each allegation, its
 * finalization and its expungement by court order are AllegationAppealService (increment 172).
 */
@Injectable()
export class AppealService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  /** Stage 11: the supervisor assigns an appealable case (IR, indicated or unsubstantiated, within the window). */
  assignAppeal(
    actor: ActorContext,
    id: string,
    input: { appealWorkerId: string; appellant: string; receivedOn: string; grounds: string },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      const window = (await this.timers.open(tx, id)).find((t) => t.key === 'appeal-visibility');
      const appealable =
        ['indicated', 'unsubstantiated'].includes(row.disposition ?? '') &&
        Boolean(window && window.dueAt > tx.now);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(
        definition,
        row.status,
        'assign-appeal',
        { userId: actor.userId, roles: caps },
        (g) => (g === 'appealable' ? appealable : false),
      );
      await tx.db.insert(appeal).values({
        agencyId: actor.agencyId,
        investigationId: id,
        status: 'under-review',
        appellant: input.appellant,
        receivedOn: input.receivedOn,
        grounds: input.grounds,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      const updated = await saveInvestigation(tx, row, {
        status: plan.to,
        appealWorkerId: input.appealWorkerId,
      });
      await this.timers.satisfy(tx, id, 'appeal-visibility');
      const decide = await hoursFor(tx, this.defs, 'appeal-decision');
      await startCaseTimer(tx, this.timers, row, {
        key: 'appeal-decision',
        label: 'Decide the appeal',
        dueAt: addHours(tx.now, decide.hours),
        owner: input.appealWorkerId,
        ruleRef: decide.ref,
      });
      await tx.audit({
        action: 'investigation.appeal-assigned',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { status: row.status },
        after: { status: plan.to, appellant: input.appellant, appealWorkerId: input.appealWorkerId },
      });
      await tx.publish({ name: INVESTIGATION_EVENTS.appealAssigned, aggregateId: id, payload: {} });
      return updated;
    });
  }

  /**
   * Stage 12: the appeal worker closes the appeal with its overall outcome. Increment 172 (APX-11):
   * the findings change per allegation (stage decisions and finalization), so the case's disposition
   * is the worst finding still on the record, not a case-level override; every allegation whose
   * appeal was started must be finalized first (S3-IR row 66: "repeat for all alleged victims").
   */
  decideAppeal(
    actor: ActorContext,
    id: string,
    input: { decision: 'upheld' | 'modified' | 'overturned'; note: string },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.appealCase(tx, id, actor);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(definition, row.status, 'decide-appeal', {
        userId: actor.userId,
        roles: caps,
      });
      const open = (await appealsOf(tx, id)).filter((a) => a.finalizeStatus !== 'approved');
      if (open.length)
        throw new InvalidTransitionError(
          `Finalize every appealed allegation first (${open.length} not finalized).`,
        );
      const findingsLeft = (await findings(tx, id)).filter((f) => !f.expungedAt).map((f) => f.finding);
      const disposition = FINDING_ORDER.find((o) => findingsLeft.includes(o)) ?? row.disposition;
      await tx.db
        .update(appeal)
        .set({
          status: 'decided',
          decision: input.decision,
          decisionNote: input.note,
          decidedBy: actor.userId,
          decidedAt: tx.now,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(appeal.investigationId, id));
      const updated = await saveInvestigation(tx, row, { status: plan.to, disposition });
      await this.timers.satisfy(tx, id, 'appeal-decision');
      await tx.audit({
        action: 'investigation.appeal-decided',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { disposition: row.disposition },
        after: { status: plan.to, decision: input.decision, disposition, note: input.note },
      });
      await tx.publish({
        name: INVESTIGATION_EVENTS.appealDecided,
        aggregateId: id,
        payload: { decision: input.decision },
      });
      return updated;
    });
  }

  private async appealCase(tx: Tx, id: string, actor: ActorContext): Promise<InvestigationRow> {
    const row = await loadInvestigation(tx, id);
    if (row.appealWorkerId !== actor.userId)
      throw new ForbiddenError('This appeal is assigned to another worker.');
    return row;
  }
}
