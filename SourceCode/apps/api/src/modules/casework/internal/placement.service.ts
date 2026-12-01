import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { placement } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type ActorContext, type Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import {
  CASEWORK_EVENTS,
  PLACEMENT_SETTING_TABLE,
  PLACEMENT_WORKFLOW,
  SERVICE_CASE_RECORD,
} from '../casework.api.js';
import { caseworkHours } from './casework.store.js';
import { IcpcLink } from './icpc-link.js';
import { CONDITION_CODE, conditionsFor, occupancy } from './placement-matching.js';
import {
  assertNoOverlap,
  localDay,
  type PlacementDetails,
  settingOfStructure,
  validateDetails,
} from './placement-form.js';
import { CaseFacts } from './case-facts.js';
import { ApprovalTrailReads } from './approval-trail-reads.js';
import { RemovalListeners } from './removal-listeners.js';
import { RemovalRules } from './removal-rules.js';
import { RemovalService } from './removal.service.js';
import {
  fieldError,
  loadPlacement,
  loadRemoval,
  parseInstant,
  placements,
  savePlacement,
} from './removal.store.js';
import { placementSettingLabel } from './approval-summaries.js';

export interface PlacementInput {
  readonly providerId: string;
  /** Code value (placement-setting, AFCARS); from the structure when not given (increment 176). */
  readonly setting?: string | undefined;
  readonly startAt: string;
  readonly justification?: string | undefined;
  /** Why the supervisor should approve a provider that is not eligible (FR4.158). */
  readonly exceptionReason?: string | undefined;
  /** AFCARS 1355.44(e)(5)–(e)(6) (increment 34): code value (placement-location) and the state or country. */
  readonly location?: string | undefined;
  readonly jurisdiction?: string | undefined;
  /** Increment 176: the CJAMS Add Provider fields. */
  readonly details?: PlacementDetails | undefined;
}

/** Which placement settings in another state need ICPC approval (increment 65, Q53-1). */
const ICPC_PLACEMENT_CHECK = 'casework.icpc-placement-check';

/**
 * Placements of a child in care with a provider (model2.json `removal`, FD 15; increments 8, 176).
 * A provider's "not accepted" response records a declined referral; an accepted one goes to the
 * supervisor. No placement may overlap another of the child (FD 15 ¶196): the current one is
 * exited first. Whether a setting needs a least-restrictive justification is a decision table (PR5).
 */
@Injectable()
export class PlacementService implements OnModuleInit {
  constructor(
    private readonly removals: RemovalService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly rules: RemovalRules,
    private readonly icpc: IcpcLink,
    private readonly listeners: RemovalListeners,
    private readonly facts: CaseFacts,
    private readonly trailReads: ApprovalTrailReads,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.placement'],
      // Increment 231 (OOH-D-32): the placement's approval trail follows its case's read rule.
      subjectTypes: ['casework.placement'],
      canReadSubject: (tx, s, p) => this.trailReads.placement(tx, s, p),
      decide: (tx, r, d, n, a) => this.decidePlacement(tx, r, d, n, a),
    });
  }

  place(actor: ActorContext, removalId: string, input: PlacementInput, caps: readonly string[]) {
    return this.removals.editable(actor, removalId, caps, ['in-care'], async (tx, removal, caseNumber) => {
      const details = input.details ?? {};
      const tz = await this.calendar.timeZone(tx);
      await validateDetails(tx, this.codes, details, localDay(tx.now, tz));
      const setting =
        input.setting ||
        (details.structure ? await settingOfStructure(tx, this.defs, details.structure) : '');
      if (!setting) throw fieldError('setting', 'REQUIRED', 'Choose the placement structure or setting.');
      await assertCodes(tx, this.codes, [
        { field: 'setting', table: 'placement-setting', value: setting },
        { field: 'location', table: 'placement-location', value: input.location ?? null },
      ]);
      const provider = await this.providers.get(tx, input.providerId);
      const startAt = parseInstant(input.startAt, 'startAt');
      if (startAt > tx.now)
        throw fieldError('startAt', 'IN_FUTURE', 'The placement start cannot be in the future.');
      if (startAt < removal.removedAt)
        throw fieldError('startAt', 'BEFORE_REMOVAL', 'A placement cannot start before the removal.');
      const { definition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
      const base = {
        agencyId: actor.agencyId,
        caseId: removal.caseId,
        episodeId: removal.id,
        providerRefId: provider.id,
        setting,
        startAt,
        location: input.location ?? null,
        jurisdiction:
          input.location && input.location !== 'in-state' ? (input.jurisdiction?.trim() ?? null) : null,
        // Increment 243 (OOH-29): the referral sent date is automatic, the day the server records it.
        details: { ...details, referralSentOn: localDay(tx.now, tz) },
        submittedBy: actor.userId,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      };
      // A declined referral is kept for the record and creates no placement (BR-PLACE-004).
      if (details.responseAccepted === 'no') {
        const plan = planTransition(definition, definition.initial, 'decline', {
          userId: actor.userId,
          roles: caps,
        });
        const [declined] = await tx.db
          .insert(placement)
          .values({ ...base, status: plan.to })
          .returning();
        if (!declined) throw new Error('Insert returned nothing');
        await tx.audit({
          action: 'casework.placement-declined',
          entityType: SERVICE_CASE_RECORD,
          entityId: removal.caseId,
          after: {
            removalId,
            placementId: declined.id,
            providerId: provider.id,
            reason: details.declineReason,
          },
        });
        return declined;
      }
      const occupied = (await occupancy(tx, [provider.id])).get(provider.id) ?? 0;
      // Increment 250 (B6): the vacancy and kinship messages for the child being placed.
      const kinshipChildren =
        (await this.providers.kinshipChildren(tx, [provider.id])).get(provider.id) ?? null;
      const conditions = (
        await conditionsFor(tx, this.defs, provider, occupied, {
          childPersonIds: [removal.childPersonId],
          kinshipChildren,
        })
      ).filter((c) => c.blocks);
      const refused = conditions.find((c) => !c.exceptionAllowed);
      if (refused)
        throw new ValidationError(refused.message, [
          {
            field: 'providerId',
            code: CONDITION_CODE[refused.condition] ?? 'PROVIDER_INELIGIBLE',
            message: refused.message,
          },
        ]);
      const exceptionReason = input.exceptionReason?.trim() ?? '';
      if (conditions.length && exceptionReason.length < 10)
        throw fieldError(
          'exceptionReason',
          'EXCEPTION_REASON_REQUIRED',
          `${conditions.map((c) => c.message).join('; ')}. Explain why the supervisor should approve an exception.`,
        );
      const existing = await placements(tx, [removal.id]);
      if (existing.some((p) => p.status === 'submitted'))
        throw new InvalidTransitionError('A placement is already waiting for the supervisor.');
      await assertNoOverlap(tx, removal.childPersonId, startAt, null);
      await this.assertNoSubsidyOverlap(tx, removal.childPersonId, startAt, tz);
      const justification = await this.assertJustification(tx, setting, input.justification);
      // Increment 243 (B6): the outside-jurisdiction check box needs where the placement is.
      if (details.outsideJurisdiction && (!input.location || input.location === 'in-state'))
        throw fieldError('location', 'REQUIRED', 'Choose where the placement outside the jurisdiction is.');
      if (input.location && input.location !== 'in-state' && !input.jurisdiction?.trim())
        throw fieldError('jurisdiction', 'REQUIRED', 'Name the state, tribal service area or country.');
      const [created] = await tx.db
        .insert(placement)
        .values({
          ...base,
          justification: justification || null,
          exceptionReason: conditions.length ? exceptionReason : null,
          status: definition.initial,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      await this.sendForApproval(
        tx,
        created.id,
        removal.caseId,
        caseNumber,
        `${provider.name} (${await this.settingLabel(tx, setting)})${conditions.length ? ` · exception: ${exceptionReason}` : ''}`,
      );
      await tx.audit({
        action: 'casework.placement-submitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: removal.caseId,
        after: { removalId, placementId: created.id, providerId: provider.id, setting },
      });
      return created;
    });
  }

  /** The setting's label for the approval inbox (found by the live walks: never the code key). */
  settingLabel(tx: Tx, setting: string): Promise<string> {
    return placementSettingLabel((table, key) => this.codes.labelOf(tx, table, key), setting);
  }

  /** The least-restrictive explanation the setting needs (`casework.placement-setting`). */
  async assertJustification(tx: Tx, setting: string, given: string | undefined): Promise<string> {
    const rule = await this.settingRules(tx, setting);
    const justification = given?.trim() ?? '';
    if (rule.needsJustification && justification.length < 10)
      throw fieldError(
        'justification',
        'JUSTIFICATION_REQUIRED',
        'Explain why this is the least restrictive, most family-like placement for the child.',
      );
    return justification;
  }

  /**
   * Increment 272 (GAP4-4, GAP4-42, S-GAP r116; Q11): a new placement cannot start on a day a
   * guardianship or adoption subsidy agreement in effect pays, unless an approved suspension covers
   * that day. The guard is the `subsidy-overlap` row of `casework.placement-date-guards` (v2, increment
   * 278). Increment 278: the video's message in generic words (GAP4-4); the screen links the
   * suspensions (code OVERLAPS_SUBSIDY).
   */
  async assertNoSubsidyOverlap(tx: Tx, childPersonId: string, startAt: Date, tz: string): Promise<void> {
    const applies = (
      await this.defs.decide(tx, 'casework.placement-date-guards', { guard: 'subsidy-overlap' })
    ).outputs[0]?.['applies'];
    if (applies !== true) return;
    const overlap = await this.listeners.placementOverlap(tx, childPersonId, localDay(startAt, tz));
    if (overlap)
      throw fieldError(
        'startAt',
        'OVERLAPS_SUBSIDY',
        `Placement date is overlapping with the ${overlap.program} agreement date. Check and correct the placement date or the ${overlap.program} suspension to proceed with the placement.`,
      );
  }

  async sendForApproval(tx: Tx, placementId: string, caseId: string, caseNumber: string, summary: string) {
    const due = await caseworkHours(tx, this.defs, 'placement-approval');
    await this.approvals.submit(tx, {
      subjectType: 'casework.placement',
      subjectId: placementId,
      recordType: SERVICE_CASE_RECORD,
      recordId: caseId,
      kind: 'casework.placement',
      title: `Placement · ${caseNumber}`,
      summary,
      dueAt: addHours(tx.now, due.hours),
    });
  }

  /** The supervisor approves or returns a placement; a returned one is edited and sent again. */
  private async decidePlacement(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const row = await loadPlacement(tx, request.subjectId);
    const { definition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
    const action = decision === 'approve' ? 'approve' : 'return';
    const plan = planTransition(definition, row.status, action, actor);
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      await this.rules.assertCanApproveNow(tx, actor, 'casework.placement');
      const removal = await loadRemoval(tx, row.episodeId);
      if (removal.status !== 'in-care')
        throw new InvalidTransitionError('The child is no longer in care; return this placement instead.');
      // Q53-1 (increment 65): the agency decides which placements in another state need ICPC approval.
      if (row.location === 'out-of-state') {
        const needs = (await this.defs.decide(tx, ICPC_PLACEMENT_CHECK, { setting: row.setting }))
          .outputs[0]?.['requiresIcpc'];
        if (needs === true && !(await this.icpc.approvedPlacement(tx, removal.childPersonId)))
          throw new InvalidTransitionError(
            'A placement in another state needs an approved ICPC request for the child first.',
          );
      }
      await assertNoOverlap(tx, removal.childPersonId, row.startAt, row.endAt, row.id);
      // Capacity is checked again when approving: another child may have taken the place (FR4.63).
      const provider = await this.providers.get(tx, row.providerRefId);
      const occupied = (await occupancy(tx, [provider.id])).get(provider.id) ?? 0;
      const full = (await conditionsFor(tx, this.defs, provider, occupied)).find(
        (c) => c.condition === 'no-capacity' && c.blocks && !c.exceptionAllowed,
      );
      if (full)
        throw new InvalidTransitionError('The provider no longer has free capacity; return this placement.');
    }
    await savePlacement(tx, row, { status: plan.to, decidedBy: actor.userId, decisionNote: note ?? null });
    await tx.audit({
      action: `casework.placement-${action === 'approve' ? 'approved' : 'returned'}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { placementId: row.id, status: plan.to, note },
    });
    if (action === 'approve') {
      // Increment 188 (IVE-FC-1): listeners that wait for the placement (the IV-E episode).
      await this.listeners.placementApproved(tx, await this.facts.removalFacts(tx, row.episodeId));
      await tx.publish({
        name: CASEWORK_EVENTS.childPlaced,
        aggregateId: row.caseId,
        payload: { placementId: row.id, removalId: row.episodeId },
      });
    }
  }

  /** Whether a setting is kin and needs a justification, from `casework.placement-setting`. */
  async settingRules(tx: Tx, setting: string): Promise<{ kin: boolean; needsJustification: boolean }> {
    const out = (await this.defs.decide(tx, PLACEMENT_SETTING_TABLE, { setting })).outputs[0] ?? {};
    return { kin: out['kin'] === true, needsJustification: out['needsJustification'] !== false };
  }
}
