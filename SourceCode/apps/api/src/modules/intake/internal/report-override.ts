import { ConcurrencyConflictError, InvalidTransitionError } from '@ccwis/contracts';
import { planTransition } from '@ccwis/engine-workflow';
import { Body, Controller, Headers, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { INTAKE_EVENTS } from '../intake.api.js';
import { ReportDecisionService } from './report-decision.service.js';
import { loadReport, type ReportRow, saveReport } from './report.store.js';

const RECORD_TYPE = 'intake.report';

/**
 * CJAMS intake override, "Navigate to Narrative" (increment 100; FD 01 CPS IR, Intake override):
 * within the override window the supervisor corrects the narrative and approves the right decision
 * directly, without returning the report to the intake worker. A screened-out report can be
 * screened in (the case opens as on a normal screen-in); screening a screened-in report out stays
 * the existing override, which ends the connected case.
 */
@Injectable()
export class ReportOverrideService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly decisions: ReportDecisionService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  /** The supervisor updates the narrative of a decided report while the window is open. */
  narrative(actor: ActorContext, id: string, expectedVersion: number, input: NarrativeInput) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.decided(tx, id, expectedVersion);
      const updated = await saveReport(tx, row, { narrative: input.narrative });
      await tx.audit({
        action: 'report.override-narrative',
        entityType: RECORD_TYPE,
        entityId: id,
        before: { narrative: row.narrative },
        after: { narrative: input.narrative, reason: input.reason },
      });
      return updated;
    });
  }

  /** Screened out, then screened in by the supervisor directly (CJAMS: approve with the correct decision). */
  screenIn(
    actor: ActorContext,
    id: string,
    expectedVersion: number,
    input: ScreenInInput,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.decided(tx, id, expectedVersion);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(
        definition,
        row.status,
        'override-screen-in',
        { userId: actor.userId, roles: caps },
        (g) => g === 'within-override-window' || (g === 'worker-chosen' && Boolean(input.workerId)),
      );
      const changes = await this.decisions.screenIn(
        tx,
        row,
        { decision: 'screen-in', ...input },
        { userId: actor.userId, roles: caps },
      );
      const updated = await saveReport(tx, row, {
        ...changes,
        ...(input.narrative ? { narrative: input.narrative } : {}),
        status: plan.to,
        decidedBy: actor.userId,
        decidedAt: tx.now,
        decisionReason: input.reason,
      });
      await tx.audit({
        action: 'report.override-screen-in',
        entityType: RECORD_TYPE,
        entityId: id,
        before: { status: row.status, ...(input.narrative ? { narrative: row.narrative } : {}) },
        after: { status: plan.to, reason: input.reason, ...changes },
      });
      await tx.publish({
        name: INTAKE_EVENTS.reportOverridden,
        aggregateId: id,
        payload: { status: plan.to },
      });
      await tx.publish({
        name: INTAKE_EVENTS.reportScreenedIn,
        aggregateId: id,
        payload: { status: plan.to },
      });
      return updated;
    });
  }

  /** A decided report whose override window is still open, at the version the supervisor saw. */
  private async decided(tx: Tx, id: string, expectedVersion: number): Promise<ReportRow> {
    const row = await loadReport(tx, id);
    if (row.version !== expectedVersion)
      throw new ConcurrencyConflictError('Someone else changed this report. Reload it.');
    if (row.status !== 'screened-in' && row.status !== 'screened-out')
      throw new InvalidTransitionError('Only a decided report can be overridden.');
    const window = (await this.timers.open(tx, id)).find((t) => t.key === 'override-window');
    if (!window || window.dueAt <= tx.now)
      throw new InvalidTransitionError('The override window for this report has closed.');
    return row;
  }
}

const text = (max: number) => z.string().trim().max(max);
const NarrativeBody = z.object({ narrative: text(20000).min(10), reason: text(2000).min(5) });
type NarrativeInput = z.infer<typeof NarrativeBody>;
const ScreenInBody = z.object({
  workerId: z.string().uuid().optional(),
  pathway: z.string().trim().min(1).max(64).optional(),
  responseHours: z.number().int().min(0).max(720).optional(),
  narrative: text(20000).min(10).optional(),
  reason: text(2000).min(5),
});
type ScreenInInput = z.infer<typeof ScreenInBody>;

/** The supervisor's "Navigate to Narrative" override (increment 100). */
@Controller('intake/reports')
export class ReportOverrideController {
  constructor(private readonly overrides: ReportOverrideService) {}

  @Post(':id/override/narrative')
  @RequirePermission('intake.report.decide', 'use')
  narrative(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.overrides.narrative(actor, id, parseIfMatch(ifMatch), parseBody(NarrativeBody, body));
  }

  @Post(':id/override/screen-in')
  @RequirePermission('intake.report.decide', 'use')
  screenIn(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.overrides.screenIn(
      actor,
      id,
      parseIfMatch(ifMatch),
      parseBody(ScreenInBody, body),
      capabilitiesOf(p.permissions),
    );
  }
}
