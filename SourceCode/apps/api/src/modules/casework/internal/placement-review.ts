import { Controller, Get, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { PLACEMENT_WORKFLOW } from '../casework.api.js';
import { CaseSubjectAccess } from './case-subject-access.js';
import { exitPart, type PlacementDetails } from './placement-form.js';
import { RemovalViews } from './removal-views.js';
import { loadPlacement, loadRemoval } from './removal.store.js';

/**
 * Increment 243 (spec part A OOH-31; spec part B, B6 "Supervisor review fields"): one placement as
 * the supervisor reviews it before Approve or Return to worker: Type, Provider Information, Referral
 * Sent Date, Description, Start Date, Outside Jurisdiction, Relationship To Child, Placement
 * Structure, Response Accepted, Reason For Decline, Rate Category, Program Name, Comments and
 * Approval Status, with the pending exit, change or void when there is one.
 *
 * Read only. The placement follows its service case's read rule (`CaseSubjectAccess`, increment
 * 140), as the approval trail does (increment 231); a refusal and a missing placement both come back
 * as the typed error the filter maps. The decision itself stays the approval queue's
 * (`POST approvals/:id/decision`).
 */
@Controller('casework/placements')
export class PlacementReviewController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: CaseSubjectAccess,
    private readonly views: RemovalViews,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  @Get(':id/review')
  @RequirePermission('casework.case.read', 'read')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const row = await loadPlacement(tx, id);
      await this.access.assertCanRead(tx, row.caseId, p.permissions);
      const removal = await loadRemoval(tx, row.episodeId);
      const provider = await this.providers.get(tx, row.providerRefId);
      const names = await this.persons.searchNames(tx, [removal.childPersonId]);
      const { definition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
      const d = (row.details ?? {}) as PlacementDetails;
      return {
        id: row.id,
        caseId: row.caseId,
        removalId: row.episodeId,
        childPersonId: removal.childPersonId,
        childName: names.get(removal.childPersonId) ?? null,
        /** Type: the placement itself, or the exit, change or void waiting for the supervisor. */
        type: row.pendingAction ?? 'placement',
        status: row.status,
        statusLabel: definition.states.find((s) => s.key === row.status)?.label ?? row.status,
        provider: {
          externalId: provider.externalId,
          name: provider.name,
          organizationName: provider.organizationName,
          address: provider.address,
          phone: provider.phone,
          primaryWorker: provider.primaryWorker,
          programName: provider.programName,
        },
        referralSentOn: d.referralSentOn ?? null,
        description: d.description ?? null,
        startAt: row.startAt.toISOString(),
        endAt: row.endAt?.toISOString() ?? null,
        outsideJurisdiction: d.outsideJurisdiction ?? (!!row.location && row.location !== 'in-state'),
        location: row.location,
        jurisdiction: row.jurisdiction,
        relationshipToChild: d.relationshipToChild ?? null,
        structure: d.structure ?? null,
        setting: row.setting,
        responseAccepted: d.responseAccepted ?? null,
        declineReason: d.declineReason ?? null,
        rateCategory: d.structure ? await this.views.rateCategory(tx, d.structure) : null,
        comments: d.responseComments ?? null,
        justification: row.justification,
        exceptionReason: row.exceptionReason,
        luggage: d.luggage ?? null,
        exit: row.exitType
          ? {
              at: row.exitAt?.toISOString() ?? null,
              type: row.exitType,
              reason: row.exitReason,
              comments: row.exitComments,
              // Increment 266: the exit's luggage answer and least restrictive explanation.
              luggage: exitPart(row.details).luggage ?? null,
              justification: exitPart(row.details).justification ?? null,
            }
          : null,
        voidReason: row.voidReason,
        decisionNote: row.decisionNote,
      };
    });
  }
}
