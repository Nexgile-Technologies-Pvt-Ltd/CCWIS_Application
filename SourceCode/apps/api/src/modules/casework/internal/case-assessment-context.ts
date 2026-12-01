import { calendarDateIn } from '@ccwis/contracts';
import { permanencyPlan } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  assessmentContextOf,
  type AssessmentContextView,
  type CareFacts,
} from '../../../common/assessment-context.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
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
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { readableCase } from './case-read-gate.js';
import { members, SEALED_READ } from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';
import { ACTIVE_EPISODE, placements, removals } from './removal.store.js';

/**
 * Increment 204 (A-15, A-16, B-16, B-17): the assessment pre-fill context of a service case — the
 * case's own read rule, then the people with their person-record pre-fill and, per child, the
 * approved permanency plan, the custody of the current removal and the current placement.
 */
@Injectable()
export class CaseAssessmentContext {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly investigations: InvestigationLink,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_PREFILL) private readonly prefill: PersonPrefillReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(ORG_UNITS) private readonly orgUnits: OrgUnitReader,
  ) {}

  of(actor: ActorContext, id: string, caps: readonly string[]): Promise<AssessmentContextView> {
    return this.uow.run(actor, async (tx) => {
      const gate = { investigations: this.investigations, intake: this.intake };
      const row = await readableCase(tx, gate, actor, id, caps);
      const people = await members(tx, id, caps.includes(SEALED_READ));
      const intake = row.reportId
        ? (await this.intake.listFacts(tx, [row.reportId])).get(row.reportId)
        : null;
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
          recordType: 'casework.service-case',
          caseId: row.id,
          caseNumber: row.caseNumber,
          workerId: row.familyWorkerId,
          supervisorId: row.supervisorId,
          headOfHouseholdPersonId: intake?.headOfHouseholdPersonId ?? null,
          program: { programArea: row.programArea, subProgramArea: row.subProgramArea },
          members: people.map((p) => ({ personId: p.personId, roles: p.roles, personRole: p.personRole })),
          caps,
          care: (ids) => this.care(tx, row.id, ids),
        },
      );
    });
  }

  /** Per child on the case: the approved permanency plan, the current removal's custody and placement. */
  private async care(tx: Tx, caseId: string, ids: readonly string[]): Promise<Map<string, CareFacts>> {
    const out = new Map<string, CareFacts>();
    if (ids.length === 0) return out;
    const plans = await tx.db
      .select()
      .from(permanencyPlan)
      .where(
        and(
          eq(permanencyPlan.caseId, caseId),
          eq(permanencyPlan.status, 'approved'),
          inArray(permanencyPlan.childPersonId, [...ids]),
        ),
      )
      .orderBy(desc(permanencyPlan.versionNo));
    const episodes = (await removals(tx, caseId)).filter((e) =>
      (ACTIVE_EPISODE as readonly string[]).includes(e.status),
    );
    const current = (
      await placements(
        tx,
        episodes.map((e) => e.id),
      )
    ).filter((p) => p.status === 'approved' && p.endAt === null);
    const zone = await this.calendar.timeZone(tx);
    for (const personId of ids) {
      const plan = plans.find((p) => p.childPersonId === personId);
      const episode = episodes.filter((e) => e.childPersonId === personId).at(-1);
      const placed = episode ? current.filter((p) => p.episodeId === episode.id).at(-1) : undefined;
      if (!plan && !episode) continue;
      const provider = placed ? await this.providers.get(tx, placed.providerRefId).catch(() => null) : null;
      out.set(personId, {
        permanencyPlan: plan
          ? {
              primaryGoal: plan.primaryGoal,
              concurrentGoal: plan.concurrentGoal,
              goalSetOn: plan.goalSetOn,
              targetOn: plan.targetOn,
            }
          : null,
        custody: episode?.legalCustody ?? null,
        placement:
          placed && provider
            ? {
                resource: provider.name,
                address: provider.address,
                setting: placed.setting,
                startOn: calendarDateIn(placed.startAt, zone),
              }
            : null,
      });
    }
    return out;
  }
}

/** `GET /casework/cases/:id/assessment-context` (increment 204): read with the case read permission. */
@Controller('casework')
export class CaseAssessmentContextController {
  constructor(private readonly context: CaseAssessmentContext) {}

  @Get('cases/:id/assessment-context')
  @RequirePermission('casework.case.read', 'read')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ): Promise<AssessmentContextView> {
    return this.context.of(a, id, capabilitiesOf(p.permissions));
  }
}
