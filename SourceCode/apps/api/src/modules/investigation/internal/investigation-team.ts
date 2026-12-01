import { InvalidTransitionError } from '@ccwis/contracts';
import { Body, Controller, Get, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { assignOptions, checkTeam, recordTeam, type TeamChoice } from '../../../common/assign-candidates.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  ORG_UNITS,
  type OrgUnitReader,
  type Principal,
} from '../../platform/platform.api.js';
import {
  CASE_ASSIGNMENTS,
  type CaseAssignments,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import {
  assertCanSee,
  type InvestigationRow,
  loadInvestigation,
  saveInvestigation,
} from './investigation.store.js';

const RECORD_TYPE = 'investigation.case';
const KEYS = {
  assign: 'investigation.case.assign',
  worker: 'investigation.case.use',
  supervisor: 'investigation.case.approve',
} as const;

/**
 * Increment 145 (CJAMS "Assign Case" after "Intake Approved Successfully", v1 f0072): the approving
 * supervisor assigns the new CPS case to one or more workers, each with a responsibility, or hands it
 * to another supervisor, while the case still waits with them (not yet accepted). Program Area and
 * Sub Area come from the pathway (read-only, as in the video). Audited; reassigning later is the
 * existing reassign (increment 84).
 */
@Injectable()
export class InvestigationTeam {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  options(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      return {
        caseKind: 'investigation' as const,
        caseNumber: row.caseNumber,
        awaitingAssignment: await this.awaiting(tx, row),
        programArea: 'child-protection',
        subProgramArea: `cps-${row.pathway}`,
        programEditable: false,
        ...(await this.candidates(tx, actor)),
      };
    });
  }

  assign(actor: ActorContext, id: string, choice: TeamChoice, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      if (!(await this.awaiting(tx, row)))
        throw new InvalidTransitionError('This case has been assigned; reassign it from the case.');
      const team = checkTeam(
        choice,
        await this.candidates(tx, actor),
        await this.codes.keys(tx, 'assignment-responsibility'),
      );
      // The SUPERVISORS tab: the other supervisor takes the case and assigns its worker later.
      const workerId = team.supervisorId ?? team.worker!.userId;
      const updated = await saveInvestigation(tx, row, {
        workerId,
        ...(team.supervisorId ? { supervisorId: team.supervisorId } : {}),
        orgUnitId: await this.users.homeUnit(tx, workerId), // increment 133: the worker's team
      });
      await this.timers.reassign(tx, id, workerId);
      if (team.supervisorId) {
        for (const responsibility of ['supervisor', 'primary'])
          await this.assignments.assign(tx, {
            recordType: RECORD_TYPE,
            recordId: id,
            userId: team.supervisorId,
            responsibility,
          });
      } else {
        // The kept supervisor stops being the primary worker even when no row is "primary".
        if (team.worker!.responsibility !== 'primary')
          await this.assignments.endFor(tx, {
            recordId: id,
            userId: row.workerId,
            responsibility: 'primary',
            endReason: 'reassigned',
          });
        await recordTeam(tx, this.assignments, RECORD_TYPE, id, team.workers);
      }
      await tx.audit({
        action: team.supervisorId ? 'investigation.supervisor-assigned' : 'investigation.assigned',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { workerId: row.workerId, supervisorId: row.supervisorId },
        after: { workerId, supervisorId: updated.supervisorId, team: team.workers },
      });
      return updated;
    });
  }

  /** Still with the approving supervisor and not yet accepted (the workflow's first status). */
  private async awaiting(tx: Tx, row: InvestigationRow): Promise<boolean> {
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    return row.status === definition.initial && row.workerId === row.supervisorId;
  }

  private candidates(tx: Tx, actor: ActorContext) {
    return assignOptions(
      tx,
      { users: this.users, assignments: this.assignments, units: this.units },
      actor,
      KEYS,
    );
  }
}

const Assignee = z.object({
  userId: z.string().uuid(),
  responsibility: z.string().regex(/^[a-z][a-z0-9-]*$/),
});
const TeamBody = z.object({
  workers: z.array(Assignee).max(20).optional(),
  supervisorId: z.string().uuid().optional(),
});

/** Increment 145: the Assign Case dialog for a new CPS case. */
@Controller('investigation/cases')
export class InvestigationTeamController {
  constructor(private readonly team: InvestigationTeam) {}

  @Get(':id/assign-options')
  @RequirePermission('investigation.case.assign', 'use')
  options(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.team.options(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/assign-team')
  @RequirePermission('investigation.case.assign', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.team.assign(a, id, parseBody(TeamBody, b), capabilitiesOf(p.permissions));
  }
}
