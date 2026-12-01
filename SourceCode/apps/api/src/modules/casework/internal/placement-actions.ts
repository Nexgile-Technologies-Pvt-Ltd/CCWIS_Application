import { InvalidTransitionError } from '@ccwis/contracts';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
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
  PLACEMENT_WORKFLOW,
  REMOVAL_WORKFLOW,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../casework.api.js';
import { caseworkHours } from './casework.store.js';
import {
  assertNoOverlap,
  assertExitBeforeAgreement,
  dischargeReasonOf,
  exitTypeRule,
  hasOpenArrangement,
  localDay,
  OPEN_ARRANGEMENT,
  type PlacementDetails,
  validateDetails,
} from './placement-form.js';
import * as exitPart from './placement-exit-options.js';
import { PlacementService } from './placement.service.js';
import { RemovalEffects } from './removal-effects.js';
import { RemovalListeners } from './removal-listeners.js';
import { RemovalRules } from './removal-rules.js';
import { RemovalService } from './removal.service.js';
import {
  fieldError,
  loadPlacement,
  loadRemoval,
  parseInstant,
  type PlacementRow,
  saveRemoval,
  savePlacement,
} from './removal.store.js';

export interface PlacementEditInput {
  readonly startAt: string;
  readonly endAt?: string | undefined;
  readonly setting: string;
  readonly justification?: string | undefined;
  readonly location?: string | undefined;
  readonly jurisdiction?: string | undefined;
  readonly details?: PlacementDetails | undefined;
}

const KIND = {
  exit: 'casework.placement-exit',
  edit: 'casework.placement-edit',
  void: 'casework.placement-void',
};
const TITLE = { exit: 'Placement exit', edit: 'Placement change', void: 'Placement void' };

/**
 * Increment 176: the CJAMS placement row actions (Module Regression r32 ADD/EDIT/EXIT/VOID; FD 15
 * ¶196-197; S-ADP r97-101; S-GAP r92-95). Exit, edit and void each go to the supervisor; an approved
 * "permanently leaving" exit ends the child's removal on the exit date. A returned placement is
 * edited and sent again; it cannot be deleted.
 */
@Injectable()
export class PlacementActions implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly removals: RemovalService,
    private readonly placements: PlacementService,
    private readonly rules: RemovalRules,
    private readonly listeners: RemovalListeners,
    private readonly effects: RemovalEffects,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [KIND.exit],
      decide: (tx, r, d, n, a) => this.decideExit(tx, r, d, n, a),
    });
    this.registry.register({
      kinds: [KIND.edit],
      decide: (tx, r, d, n, a) => this.decideEdit(tx, r, d, n, a),
    });
    this.registry.register({
      kinds: [KIND.void],
      decide: (tx, r, d, n, a) => this.decideVoid(tx, r, d, n, a),
    });
  }

  requestExit(actor: ActorContext, id: string, input: exitPart.PlacementExitInput, caps: readonly string[]) {
    return this.work(actor, id, caps, ['in-care'], async (tx, row, caseNumber) => {
      if (row.status !== 'approved' || row.endAt || row.pendingAction)
        throw new InvalidTransitionError('Only a current placement with nothing waiting can be exited.');
      await assertCodes(tx, this.codes, [
        { field: 'exitType', table: 'placement-exit-type', value: input.exitType },
        { field: 'exitReason', table: 'placement-exit-reason', value: input.exitReason },
        { field: 'transferAgency', table: 'transfer-agency', value: input.transferAgency ?? null },
      ]);
      const exitAt = parseInstant(input.exitAt, 'exitAt');
      if (exitAt > tx.now) throw fieldError('exitAt', 'IN_FUTURE', 'The exit cannot be in the future.');
      if (exitAt < row.startAt)
        throw fieldError('exitAt', 'BEFORE_START', 'The exit cannot be before the placement began.');
      const type = await exitTypeRule(tx, this.defs, input.exitType);
      const discharge = await dischargeReasonOf(tx, this.defs, input.exitReason);
      if (type.endsRemoval && !discharge)
        throw fieldError('exitReason', 'NOT_A_PERMANENT_EXIT', 'Choose a reason for exit that ends care.');
      exitPart.assertReasonOffered(type.reasons, input.exitReason); // increment 266
      if (type.endsRemoval && discharge === 'transfer' && !input.transferAgency)
        throw fieldError('transferAgency', 'REQUIRED', 'Choose the agency the child is transferred to.');
      if (type.endsRemoval && (await hasOpenArrangement(tx, row.episodeId))) throw OPEN_ARRANGEMENT();
      const removal = await loadRemoval(tx, row.episodeId);
      const dates = await this.listeners.placementDates(tx, removal.childPersonId);
      const tz = await this.calendar.timeZone(tx);
      const days = { exitOn: localDay(exitAt, tz), removedOn: localDay(removal.removedAt, tz) };
      await assertExitBeforeAgreement(tx, this.defs, dates.agreementStartOn, days);
      const updated = await savePlacement(tx, row, {
        pendingAction: 'exit',
        exitAt,
        exitType: input.exitType,
        exitReason: input.exitReason,
        exitComments: input.comments?.trim() || null,
        revision: input.transferAgency ? { transferAgency: input.transferAgency } : null,
        details: { ...(row.details ?? {}), exit: exitPart.exitDetails(input) },
        submittedBy: actor.userId,
      });
      await this.submit(tx, row, 'exit', caseNumber);
      return updated;
    });
  }

  /** Increment 266: the Exit form's options (placement-exit-options.ts). */
  exitOptions(actor: ActorContext, id: string, caps: readonly string[]) {
    const deps = { codes: this.codes, defs: this.defs, calendar: this.calendar, listeners: this.listeners };
    return this.work(actor, id, caps, ['in-care'], (tx, row) => exitPart.exitOptionsFor(tx, deps, row));
  }

  /** A returned placement is corrected in place; an approved or ended one waits for the supervisor. */
  edit(actor: ActorContext, id: string, input: PlacementEditInput, caps: readonly string[], ver?: number) {
    return this.work(actor, id, caps, ['in-care', 'exit-requested', 'ended'], async (tx, row, caseNumber) => {
      assertVersion(row.version, ver, 'placement');
      if (!['returned', 'approved', 'ended'].includes(row.status))
        throw new InvalidTransitionError('This placement cannot be changed in its current state.');
      const removal = await loadRemoval(tx, row.episodeId);
      const tz = await this.calendar.timeZone(tx);
      const details = { ...(row.details as PlacementDetails), ...(input.details ?? {}) };
      await validateDetails(tx, this.codes, details, localDay(tx.now, tz));
      await assertCodes(tx, this.codes, [
        { field: 'setting', table: 'placement-setting', value: input.setting },
        { field: 'location', table: 'placement-location', value: input.location ?? null },
      ]);
      const startAt = parseInstant(input.startAt, 'startAt');
      const endAt = row.status === 'ended' && input.endAt ? parseInstant(input.endAt, 'endAt') : row.endAt;
      if (startAt > tx.now)
        throw fieldError('startAt', 'IN_FUTURE', 'The placement start cannot be in the future.');
      if (startAt < removal.removedAt)
        throw fieldError('startAt', 'BEFORE_REMOVAL', 'A placement cannot start before the removal.');
      if (endAt && endAt <= startAt)
        throw fieldError('endAt', 'BEFORE_START', 'The end must be after the start.');
      await assertNoOverlap(tx, removal.childPersonId, startAt, endAt, row.id);
      const justification = await this.placements.assertJustification(tx, input.setting, input.justification);
      const changes = {
        startAt,
        endAt,
        setting: input.setting,
        justification: justification || null,
        location: input.location ?? null,
        jurisdiction:
          input.location && input.location !== 'in-state' ? (input.jurisdiction?.trim() ?? null) : null,
        details,
      };
      if (row.status === 'returned') return savePlacement(tx, row, changes);
      if (row.pendingAction)
        throw new InvalidTransitionError('A change to this placement is already waiting for the supervisor.');
      const updated = await savePlacement(tx, row, {
        pendingAction: 'edit',
        revision: { ...changes, startAt: startAt.toISOString(), endAt: endAt?.toISOString() ?? null },
        submittedBy: actor.userId,
      });
      await this.submit(tx, row, 'edit', caseNumber);
      return updated;
    });
  }

  resubmit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.work(actor, id, caps, ['in-care'], async (tx, row, caseNumber) => {
      const { definition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
      const plan = planTransition(definition, row.status, 'resubmit', { userId: actor.userId, roles: caps });
      const removal = await loadRemoval(tx, row.episodeId);
      await assertNoOverlap(tx, removal.childPersonId, row.startAt, row.endAt, row.id);
      await this.placements.assertJustification(tx, row.setting, row.justification ?? undefined);
      const updated = await savePlacement(tx, row, {
        status: plan.to,
        submittedBy: actor.userId,
        decisionNote: null,
      });
      await this.placements.sendForApproval(
        tx,
        row.id,
        row.caseId,
        caseNumber,
        `Sent again (${await this.placements.settingLabel(tx, row.setting)})`,
      );
      await tx.audit({
        action: 'casework.placement-resubmitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { placementId: row.id },
      });
      return updated;
    });
  }

  requestVoid(actor: ActorContext, id: string, input: { reason: string }, caps: readonly string[]) {
    return this.work(actor, id, caps, ['in-care', 'exit-requested', 'ended'], async (tx, row, caseNumber) => {
      if (!['approved', 'ended'].includes(row.status) || row.pendingAction)
        throw new InvalidTransitionError('Only an approved placement with nothing waiting can be voided.');
      const updated = await savePlacement(tx, row, {
        pendingAction: 'void',
        voidReason: input.reason.trim(),
        submittedBy: actor.userId,
      });
      await this.submit(tx, row, 'void', caseNumber);
      return updated;
    });
  }

  private async decideExit(
    tx: Tx,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await loadPlacement(tx, r.subjectId);
    if (row.pendingAction !== 'exit')
      throw new InvalidTransitionError('No exit is waiting for this placement.');
    if (d === 'return')
      return this.clear(tx, row, 'exit', note, {
        ...exitPart.CLEARED_EXIT,
        details: exitPart.withoutExit(row.details),
      });
    const { definition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
    const plan = planTransition(definition, row.status, 'approve-exit', actor);
    assertCanApprove(definition, 'approve-exit', r.submittedBy, actor);
    await this.rules.assertCanApproveNow(tx, actor, KIND.exit);
    const type = await exitTypeRule(tx, this.defs, row.exitType ?? '');
    await savePlacement(tx, row, {
      status: plan.to,
      endAt: row.exitAt,
      endReason: type.endReason || 'other',
      pendingAction: null,
      revision: null,
      decidedBy: actor.userId,
      decisionNote: note ?? null,
    });
    await this.audit(tx, row, 'exit-approved', note);
    const removal = await loadRemoval(tx, row.episodeId);
    if (type.endsRemoval && removal.status === 'in-care' && row.exitAt)
      await this.endRemoval(tx, removal, row, actor);
  }

  private async decideEdit(
    tx: Tx,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await loadPlacement(tx, r.subjectId);
    if (row.pendingAction !== 'edit' || !row.revision)
      throw new InvalidTransitionError('No change is waiting for this placement.');
    if (d === 'return') return this.clear(tx, row, 'edit', note, { revision: null });
    const { definition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
    const action = row.status === 'ended' ? 'approve-edit-ended' : 'approve-edit';
    planTransition(definition, row.status, action, actor);
    assertCanApprove(definition, action, r.submittedBy, actor);
    const rev = row.revision as Record<string, unknown> & { startAt: string; endAt: string | null };
    const startAt = new Date(rev.startAt);
    const endAt = rev.endAt ? new Date(rev.endAt) : null;
    await assertNoOverlap(tx, (await loadRemoval(tx, row.episodeId)).childPersonId, startAt, endAt, row.id);
    await savePlacement(tx, row, {
      startAt,
      endAt,
      setting: String(rev['setting']),
      justification: (rev['justification'] as string | null) ?? null,
      location: (rev['location'] as string | null) ?? null,
      jurisdiction: (rev['jurisdiction'] as string | null) ?? null,
      details: (rev['details'] as Record<string, unknown>) ?? row.details,
      revision: null,
      pendingAction: null,
      decidedBy: actor.userId,
      decisionNote: note ?? null,
    });
    await this.audit(tx, row, 'edit-approved', note);
  }

  private async decideVoid(
    tx: Tx,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await loadPlacement(tx, r.subjectId);
    if (row.pendingAction !== 'void')
      throw new InvalidTransitionError('No void is waiting for this placement.');
    if (d === 'return') return this.clear(tx, row, 'void', note, { voidReason: null });
    const { definition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
    const plan = planTransition(definition, row.status, 'approve-void', actor);
    assertCanApprove(definition, 'approve-void', r.submittedBy, actor);
    await savePlacement(tx, row, {
      status: plan.to,
      pendingAction: null,
      decidedBy: actor.userId,
      decisionNote: note ?? null,
    });
    await this.audit(tx, row, 'voided', note);
  }

  /** The removal ends with the placement's exit (S-ADP r97-101); the exit reason gives AFCARS (g)(3). */
  private async endRemoval(
    tx: Tx,
    removal: Awaited<ReturnType<typeof loadRemoval>>,
    row: PlacementRow,
    actor: Actor,
  ) {
    const { definition } = await this.defs.currentWorkflow(tx, REMOVAL_WORKFLOW);
    const plan = planTransition(definition, removal.status, 'end-by-placement-exit', actor);
    if (await hasOpenArrangement(tx, removal.id))
      throw new InvalidTransitionError('End the living arrangement first; then approve the exit.');
    const dischargeReason = await dischargeReasonOf(tx, this.defs, row.exitReason ?? '');
    const transferAgency = (row.revision as { transferAgency?: string } | null)?.transferAgency ?? null;
    await saveRemoval(tx, removal, {
      status: plan.to,
      exitAt: row.exitAt,
      exitReason: dischargeReason,
      exitNote: row.exitComments,
      exitRecordedAt: tx.now,
      exitTransferAgency: dischargeReason === 'transfer' ? transferAgency : null,
      decidedBy: actor.userId,
    });
    await this.effects.ended(tx, removal, row.exitAt!); // increment 266: the out-of-home program ends
    await tx.audit({
      action: 'casework.exited-care',
      entityType: SERVICE_CASE_RECORD,
      entityId: removal.caseId,
      after: { removalId: removal.id, exitReason: dischargeReason, placementId: row.id },
    });
    await this.listeners.removalEnded(tx, await this.cases.removalFacts(tx, removal.id));
    await tx.publish({
      name: CASEWORK_EVENTS.exitedCare,
      aggregateId: removal.caseId,
      payload: { removalId: removal.id, exitReason: dischargeReason },
    });
  }

  private async submit(tx: Tx, row: PlacementRow, what: keyof typeof KIND, caseNumber: string) {
    const due = await caseworkHours(tx, this.defs, 'placement-approval');
    await this.approvals.submit(tx, {
      subjectType: 'casework.placement',
      subjectId: row.id,
      recordType: SERVICE_CASE_RECORD,
      recordId: row.caseId,
      kind: KIND[what],
      title: `${TITLE[what]} · ${caseNumber}`,
      summary: `Placement from ${row.startAt.toISOString().slice(0, 10)}`,
      dueAt: addHours(tx.now, due.hours),
    });
    await this.audit(tx, row, `${what}-requested`);
  }

  private async clear(
    tx: Tx,
    row: PlacementRow,
    what: string,
    note: string | undefined,
    extra: Partial<PlacementRow>,
  ) {
    await savePlacement(tx, row, { ...extra, pendingAction: null, decisionNote: note ?? null });
    await this.audit(tx, row, `${what}-returned`, note);
  }

  private audit(tx: Tx, row: PlacementRow, what: string, note?: string) {
    return tx.audit({
      action: `casework.placement-${what}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { placementId: row.id, ...(note ? { note } : {}) },
    });
  }

  /** The case's family worker acts on a placement of a removal in one of the given states. */
  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    removalStatuses: readonly string[],
    fn: (tx: Tx, row: PlacementRow, caseNumber: string) => Promise<T>,
  ): Promise<T> {
    return this.uow.run(actor, async (tx) => {
      const row = await loadPlacement(tx, id);
      const { caseNumber } = await this.removals.editableIn(tx, row.episodeId, caps, removalStatuses);
      return fn(tx, row, caseNumber);
    });
  }
}
