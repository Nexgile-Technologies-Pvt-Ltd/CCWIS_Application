import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseAssessment } from '@ccwis/db';
import { Body, Controller, Get, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assignOptions } from '../../../common/assign-candidates.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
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
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertCanSee, loadCase } from './casework.store.js';

/** Which templates assign someone on acceptance, and with which responsibility (product default). */
export const ACCEPT_ASSIGNMENT_RULE = 'assessment.accept-assignment';
const KEYS = {
  assign: 'casework.case.assign',
  worker: 'casework.case.use',
  supervisor: 'casework.case.approve',
} as const;

/** The responsibility accepting this template assigns (the meeting facilitator), or null for none. */
export async function acceptAssignment(
  tx: Tx,
  defs: Pick<DefinitionReader, 'decide'>,
  template: string,
): Promise<string | null> {
  const out = await defs.decide(tx, ACCEPT_ASSIGNMENT_RULE, { template }).catch(() => null);
  const responsibility = out?.outputs[0]?.['responsibility'];
  return typeof responsibility === 'string' && responsibility ? responsibility : null;
}

const AssignBody = z.object({ unitId: z.string().uuid(), userId: z.string().uuid() });

/**
 * Increment 209 (owner decision Q3; 209.md "Assign to Facilitator"): when the supervisor accepts a
 * facilitated meeting referral, they choose a facilitation unit and a social worker in it. The
 * people offered are the Assign Case dialog's (increment 145 `assignOptions`: workers in the
 * assigner's scope, with their home unit and case load). Saving records a dated case assignment
 * (increment 120, `workflow.case_assignment`) with the rule's responsibility, alongside the case's
 * other workers, so the facilitator is on the case's ASSIGNMENTS and gains assignment access; the
 * audit entry names the assessment and the unit. No new table.
 */
@Injectable()
export class AssessmentFacilitatorService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
  ) {}

  options(actor: ActorContext, assessmentId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { responsibility } = await this.accepted(tx, assessmentId, actor, caps);
      const { units, defaultUnitId, workers } = await this.offered(tx, actor);
      return { responsibility, units, defaultUnitId, workers };
    });
  }

  assign(actor: ActorContext, assessmentId: string, body: unknown, caps: readonly string[]) {
    const input = parseBody(AssignBody, body);
    return this.uow.run(actor, async (tx) => {
      const { row, responsibility } = await this.accepted(tx, assessmentId, actor, caps);
      const worker = (await this.offered(tx, actor)).workers.find((w) => w.id === input.userId);
      if (!worker || worker.homeUnitId !== input.unitId) {
        const message = 'Choose a social worker in the selected unit.';
        throw new ValidationError(message, [{ field: 'userId', code: 'OUT_OF_SCOPE', message }]);
      }
      await this.assignments.assign(tx, {
        recordType: SERVICE_CASE_RECORD,
        recordId: row.caseId,
        userId: worker.id,
        responsibility,
        alongside: true,
      });
      const after = {
        assessmentId,
        template: row.template,
        unitId: input.unitId,
        userId: worker.id,
        responsibility,
      };
      await tx.audit({
        action: 'casework.assessment-facilitator-assigned',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after,
      });
      return { ...after, facilitator: worker.displayName };
    });
  }

  private offered(tx: Tx, actor: ActorContext) {
    const deps = { users: this.users, assignments: this.assignments, units: this.units };
    return assignOptions(tx, deps, actor, KEYS);
  }

  /** The approved assessment on a case the supervisor can see, and the responsibility its rule gives. */
  private async accepted(tx: Tx, id: string, actor: ActorContext, caps: readonly string[]) {
    const [row] = await tx.db
      .select()
      .from(caseAssessment)
      .where(and(eq(caseAssessment.id, id), isNull(caseAssessment.deletedAt)));
    if (!row) throw new NotFoundError('Assessment not found');
    assertCanSee(await loadCase(tx, row.caseId), actor, caps);
    const responsibility = await acceptAssignment(tx, this.defs, row.template);
    if (!responsibility) {
      const message = 'This assessment type does not assign a facilitator.';
      throw new ValidationError(message, [{ field: 'template', code: 'NOT_OFFERED', message }]);
    }
    if (row.status !== 'approved')
      throw new InvalidTransitionError('Assign a facilitator once the assessment is accepted.');
    return { row, responsibility };
  }
}

@Controller('casework')
export class AssessmentFacilitatorController {
  constructor(private readonly service: AssessmentFacilitatorService) {}

  /** Increment 209 (Q3): the units and social workers "Assign to Facilitator" offers. */
  @Get('assessments/:id/facilitator-options')
  @RequirePermission('casework.case.approve', 'use')
  options(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.options(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 209 (Q3): assigns the chosen facilitator to the case (audited). */
  @Post('assessments/:id/facilitator')
  @RequirePermission('casework.case.approve', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.assign(a, id, b, capabilitiesOf(p.permissions));
  }
}
