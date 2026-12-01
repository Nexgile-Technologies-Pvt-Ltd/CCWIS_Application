import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  PERSON_DIRECTORY,
  type PersonDirectory,
  PROGRAM_ASSIGNMENTS,
  type ProgramAssignments,
} from '../../person/person.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { readableCase } from './case-read-gate.js';
import { members, SEALED_READ } from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';
import { removals } from './removal.store.js';

/** Increment 234: the table naming the parents' program and which case members get it. */
export const REMOVAL_PARENT_PROGRAM_TABLE = 'casework.removal-parent-program';
/** An approved removal that has not ended: the child is in out-of-home care. */
const APPROVED = new Set(['in-care', 'exit-requested']);

export interface ParentProgramPrompt {
  readonly personId: string;
  readonly givenName: string;
  readonly familyName: string;
  /** The earliest removal date of the case's children in care (the Start Date default). */
  readonly startOn: string;
  readonly programArea: string;
  readonly subProgramArea: string | null;
  /** The parent already has another open assignment: the Program Assignment Alert comes first. */
  readonly hasOpenAssignment: boolean;
}

/**
 * Increment 234 (OOH-25; spec part B §B4 "the parents get the auxiliary program"): after a
 * supervisor approves a child's removal, each case member holding a role named in
 * `casework.removal-parent-program` (the parents by default) who is not yet open in that program is
 * offered it in the Add assignment pop-up, starting on the removal date. This is a read: nothing is
 * stored until the worker saves the assignment through the program-assignment route, which applies
 * the Program Assignment Alert and audits the choice. Reading needs the case's own read rule.
 */
@Injectable()
export class RemovalParentPrograms {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly investigations: InvestigationLink,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  prompts(actor: ActorContext, caseId: string, caps: readonly string[]): Promise<ParentProgramPrompt[]> {
    return this.uow.run(actor, async (tx) => {
      const gate = { investigations: this.investigations, intake: this.intake };
      const row = await readableCase(tx, gate, actor, caseId, caps);
      if (row.status !== 'open') return [];
      return this.promptsIn(tx, caseId, caps.includes(SEALED_READ));
    });
  }

  private async promptsIn(tx: Tx, caseId: string, includeSealed: boolean): Promise<ParentProgramPrompt[]> {
    const inCare = (await removals(tx, caseId)).filter((r) => APPROVED.has(r.status));
    if (!inCare.length) return [];
    const out = (await this.defs.decide(tx, REMOVAL_PARENT_PROGRAM_TABLE, { event: 'removal-approved' }))
      .outputs[0];
    const programArea = String(out?.['programArea'] ?? '');
    if (!programArea || !this.programs.openAreasOf) return [];
    const roles = String(out?.['memberRoles'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const removed = new Set(inCare.map((r) => r.childPersonId));
    const parents = (await members(tx, caseId, includeSealed)).filter(
      (m) => !removed.has(m.personId) && m.roles.some((r) => roles.includes(r)),
    );
    if (!parents.length) return [];
    const ids = parents.map((p) => p.personId);
    const open = await this.programs.openAreasOf(tx, SERVICE_CASE_RECORD, caseId, ids);
    const waiting = ids.filter((id) => !(open.get(id) ?? []).includes(programArea));
    if (!waiting.length) return [];
    const zone = await this.calendar.timeZone(tx);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    const startOn = inCare.map((r) => day.format(r.removedAt)).sort()[0]!;
    const names = new Map((await this.persons.summaries(tx, waiting)).map((p) => [p.id, p]));
    return waiting.flatMap((personId) => {
      const p = names.get(personId);
      if (!p) return [];
      return [
        {
          personId,
          givenName: p.givenName,
          familyName: p.familyName,
          startOn,
          programArea,
          subProgramArea: String(out?.['subProgramArea'] ?? '') || null,
          hasOpenAssignment: (open.get(personId) ?? []).length > 0,
        },
      ];
    });
  }
}

/** Increment 234: the parents' program prompt after a child's removal is approved. */
@Controller('casework')
export class RemovalParentProgramsController {
  constructor(private readonly service: RemovalParentPrograms) {}

  @Get('cases/:id/removal-parent-programs')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ): Promise<ParentProgramPrompt[]> {
    return this.service.prompts(a, id, capabilitiesOf(p.permissions));
  }
}
