import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { Body, Controller, Get, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { assignOptions, checkTeam, type TeamChoice } from '../../../common/assign-candidates.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PROGRAM_ASSIGNMENTS, type ProgramAssignments } from '../../person/person.api.js';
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
import { assertCanSee, caseConfig, loadCase, saveCase, type ServiceCaseRow } from './casework.store.js';
import { subAreasFor } from './program-sub-areas.js';
import { ServiceCaseService } from './service-case.service.js';

const KEYS = {
  assign: 'casework.case.assign',
  worker: 'casework.case.use',
  supervisor: 'casework.case.approve',
} as const;

export interface ServiceTeamChoice extends TeamChoice {
  readonly programArea: string;
  readonly subProgramArea: string;
}

/**
 * Increment 145 (CJAMS "Assign Service Case" after "Intake Approved Successfully", v3 f0060): while
 * the new service case waits to be assigned, its supervisor chooses Program Area* and Program Sub
 * Area* (prefilled from the request, editable) and assigns one or more workers, each with a
 * responsibility, or hands the case to another supervisor (who assigns its worker later). The
 * case's program assignments opened today take the chosen program in place. Audited.
 */
@Injectable()
export class CaseTeamService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly cases: ServiceCaseService,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
  ) {}

  options(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, id);
      assertCanSee(row, actor, caps);
      const areas = await this.codes.keys(tx, 'program-area');
      const programAreas = [];
      for (const key of areas)
        programAreas.push({ key, subAreas: (await subAreasFor(tx, this.defs, key)) ?? [] });
      return {
        caseKind: 'service' as const,
        caseNumber: row.caseNumber,
        awaitingAssignment: awaiting(row),
        programArea: row.programArea,
        subProgramArea: row.subProgramArea,
        // Increment 175 (CJAMS Kinship): not editable where the case type fixes them.
        programEditable: (await caseConfig(tx, this.defs, row.caseType)).programEditable,
        programAreas,
        responsibilities: await this.responsibilities(tx),
        ...(await this.candidates(tx, actor)),
      };
    });
  }

  assign(actor: ActorContext, id: string, choice: ServiceTeamChoice, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      let row = await loadCase(tx, id);
      assertCanSee(row, actor, caps);
      if (!awaiting(row))
        throw new InvalidTransitionError('This case has been assigned; reassign it from the case.');
      const team = checkTeam(choice, await this.candidates(tx, actor), await this.responsibilities(tx), {
        familyFirst: await this.rule(tx, 'family-first'),
        oneFamilyWorker: await this.rule(tx, 'one-family-worker'),
      });
      // Increment 175: a program the case type fixes (kinship, from the intake) is kept as it is.
      if ((await caseConfig(tx, this.defs, row.caseType)).programEditable)
        row = await this.setProgram(tx, row, choice.programArea, choice.subProgramArea);
      if (team.worker) return this.cases.assignIn(tx, row, team.worker.userId, caps, team.workers);
      // The SUPERVISORS tab: the other supervisor holds the case "to be assigned" (increment 120).
      const updated = await saveCase(tx, row, { supervisorId: team.supervisorId });
      await this.assignments.assign(tx, {
        recordType: SERVICE_CASE_RECORD,
        recordId: id,
        userId: team.supervisorId!,
        responsibility: 'supervisor',
      });
      await tx.audit({
        action: 'casework.case-supervisor-assigned',
        entityType: SERVICE_CASE_RECORD,
        entityId: id,
        before: { supervisorId: row.supervisorId },
        after: { supervisorId: team.supervisorId },
      });
      return updated;
    });
  }

  /** Program Area* and Program Sub Area* (the sub area must belong to the area). */
  private async setProgram(tx: Tx, row: ServiceCaseRow, programArea: string, subProgramArea: string) {
    await assertCodes(tx, this.codes, [
      { field: 'programArea', table: 'program-area', value: programArea },
      { field: 'subProgramArea', table: 'sub-program-area', value: subProgramArea },
    ]);
    const allowed = await subAreasFor(tx, this.defs, programArea);
    if (allowed && !allowed.includes(subProgramArea)) {
      const message = 'Choose a sub area of the program area.';
      throw new ValidationError(message, [{ field: 'subProgramArea', code: 'INVALID', message }]);
    }
    if (row.programArea === programArea && row.subProgramArea === subProgramArea) return row;
    const updated = await saveCase(tx, row, { programArea, subProgramArea });
    await this.programs.setOpening(tx, {
      recordType: 'casework.service-case',
      recordId: row.id,
      programArea,
      subProgramArea,
    });
    await tx.audit({
      action: 'casework.case-program-set',
      entityType: SERVICE_CASE_RECORD,
      entityId: row.id,
      before: { programArea: row.programArea, subProgramArea: row.subProgramArea },
      after: { programArea, subProgramArea },
    });
    return updated;
  }

  /** casework.assignment-rules (increment 175): a setting, true unless the table says false. */
  private async rule(tx: Tx, setting: string): Promise<boolean> {
    return (
      (await this.defs.decide(tx, 'casework.assignment-rules', { setting }).catch(() => null))?.outputs[0]?.[
        'value'
      ] === true
    );
  }

  /** The Responsibility list: Administrative, Child, Family (CJAMS); Primary only where the agency offers it. */
  private async responsibilities(tx: Tx): Promise<string[]> {
    const primary = await this.rule(tx, 'offer-primary');
    return (await this.codes.keys(tx, 'assignment-responsibility')).filter(
      // Increment 209-210: the meeting facilitator is assigned on the referral, not on the case team.
      (k) => k !== 'supervisor' && k !== 'meeting-facilitator' && (primary || k !== 'primary'),
    );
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

/** The case still waits for its worker (status "to be assigned", no family worker). */
const awaiting = (row: ServiceCaseRow) => row.status === 'to-be-assigned' && !row.familyWorkerId;

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const TeamBody = z.object({
  workers: z
    .array(z.object({ userId: z.string().uuid(), responsibility: code }))
    .max(20)
    .optional(),
  supervisorId: z.string().uuid().optional(),
  programArea: code,
  subProgramArea: code,
});

/** Increment 145: the Assign Service Case dialog. */
@Controller('casework/cases')
export class CaseTeamController {
  constructor(private readonly team: CaseTeamService) {}

  @Get(':id/assign-options')
  @RequirePermission('casework.case.assign', 'use')
  options(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.team.options(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/assign-team')
  @RequirePermission('casework.case.assign', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.team.assign(a, id, parseBody(TeamBody, b), capabilitiesOf(p.permissions));
  }
}
