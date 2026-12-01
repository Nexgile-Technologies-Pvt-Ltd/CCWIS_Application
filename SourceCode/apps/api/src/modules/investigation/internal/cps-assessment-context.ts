import { ForbiddenError } from '@ccwis/contracts';
import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { assessmentContextOf, type AssessmentContextView } from '../../../common/assessment-context.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  PERSON_DIRECTORY,
  PERSON_PREFILL,
  type PersonDirectory,
  type PersonPrefillReader,
} from '../../person/person.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  ORG_UNITS,
  type OrgUnitReader,
  type Principal,
} from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { assertCanSee, canSeeRestricted, loadInvestigation, participants } from './investigation.store.js';

/**
 * The maltreator role is left out of the pre-fill: the case view hides it per viewer once an
 * allegation is expunged (increment 172), and an assessment form has no need of it.
 */
const WITHHELD_ROLES = new Set(['alleged-maltreator']);

/**
 * Increment 204 (A-15, A-16): the assessment pre-fill context of a CPS case, under the case's own
 * read rule (expunged, restricted). Permanency, custody and placement belong to the service case,
 * so they are null here.
 */
@Injectable()
export class CpsAssessmentContext {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_PREFILL) private readonly prefill: PersonPrefillReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(ORG_UNITS) private readonly orgUnits: OrgUnitReader,
  ) {}

  of(actor: ActorContext, id: string, caps: readonly string[]): Promise<AssessmentContextView> {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      if ((await this.intake.restricted(tx, [row.reportId])).size && !canSeeRestricted(row, actor, caps))
        throw new ForbiddenError('This case is restricted.');
      const people = await participants(tx, id);
      const intake = (await this.intake.listFacts(tx, [row.reportId])).get(row.reportId);
      return assessmentContextOf(
        tx,
        {
          persons: this.persons,
          prefill: this.prefill,
          users: this.users,
          defs: this.defs,
          orgUnits: this.orgUnits,
        },
        {
          recordType: 'investigation.case',
          caseId: row.id,
          caseNumber: row.caseNumber,
          workerId: row.workerId,
          supervisorId: row.supervisorId,
          headOfHouseholdPersonId: intake?.headOfHouseholdPersonId ?? null,
          program: null,
          members: people.map((p) => ({
            personId: p.personId,
            roles: p.roles.filter((r) => !WITHHELD_ROLES.has(r)),
            personRole: p.personRole,
          })),
          caps,
        },
      );
    });
  }
}

/** `GET /investigation/cases/:id/assessment-context` (increment 204): read with the case read permission. */
@Controller('investigation/cases')
export class CpsAssessmentContextController {
  constructor(private readonly context: CpsAssessmentContext) {}

  @Get(':id/assessment-context')
  @RequirePermission('investigation.case.read', 'read')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ): Promise<AssessmentContextView> {
    return this.context.of(a, id, capabilitiesOf(p.permissions));
  }
}
