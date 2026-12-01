import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { removalEpisode } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertVersion } from '../../../common/zod-body.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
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
  REMOVAL_RECORD,
  REMOVAL_WORKFLOW,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../casework.api.js';
import { assertFamilyWorker, caseworkHours, loadCase } from './casework.store.js';
import {
  loadRemoval,
  placements,
  type RemovalRow,
  saveRemoval,
  savePlacement,
  arrangements,
  parseInstant,
  startOfDay,
  fieldError,
} from './removal.store.js';
import { RemovalEffects } from './removal-effects.js';
import { CourtLink } from './court-link.js';
import { ApprovalTrailReads } from './approval-trail-reads.js';
import { type RemovalInput, removalColumns, validateRemoval } from './removal-form.js';
import { RemovalListeners } from './removal-listeners.js';
import { RemovalRules } from './removal-rules.js';

export type { RemovalInput } from './removal-form.js';

export interface ShelterHearingInput {
  readonly shelterHearingOn: string;
  readonly contraryToWelfare: boolean;
  readonly removalNecessary: boolean;
  readonly reasonableEfforts: boolean;
}

export interface ExitInput {
  readonly exitAt: string;
  readonly exitReason: string;
  readonly note?: string | undefined;
  /** AFCARS 1355.44(g)(4): the receiving agency when the exit is a transfer (code transfer-agency). */
  readonly transferAgency?: string | undefined;
}

/**
 * Child removal and foster care placement (model2.json flow `removal`, FD 15; increment 8). A
 * removal is recorded on an open service case by its family worker and approved by a supervisor;
 * placements and exit from care are approved too. Rules about settings are a decision table (PR5).
 */
@Injectable()
export class RemovalService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly rules: RemovalRules,
    private readonly listeners: RemovalListeners,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    private readonly effects: RemovalEffects,
    private readonly court: CourtLink,
    private readonly trailReads: ApprovalTrailReads,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.removal'],
      decide: (tx, r, d, n, a) => this.decideRemoval(tx, r, d, n, a),
      // Increment 242 (B4): the supervisor's Removal History reads the removal's approval trail.
      subjectTypes: [REMOVAL_RECORD],
      canReadSubject: (tx, s, p) => this.trailReads.removal(tx, s, p),
    });
    this.registry.register({
      kinds: ['casework.removal-exit'],
      decide: (tx, r, d, n, a) => this.decideExit(tx, r, d, n, a),
    });
  }

  /** A removal starts as a draft on the case; one active episode per child (FD 15). */
  record(actor: ActorContext, caseId: string, input: RemovalInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      await validateRemoval(tx, this.codes, caseId, input, this.defs);
      const legalCustody = await this.legalCustodyFor(tx, caseId, input.childPersonId, input.legalCustody);
      const existing = await tx.db
        .select({ status: removalEpisode.status })
        .from(removalEpisode)
        .where(and(eq(removalEpisode.caseId, caseId), eq(removalEpisode.childPersonId, input.childPersonId)));
      if (existing.some((e) => e.status !== 'ended'))
        throw new InvalidTransitionError('This child already has a removal that has not ended.');
      const { definition, version } = await this.defs.currentWorkflow(tx, REMOVAL_WORKFLOW);
      const [created] = await tx.db
        .insert(removalEpisode)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId,
          episodeNo: existing.length + 1,
          status: definition.initial,
          workflowVersion: version,
          ...removalColumns({ ...input, legalCustody }),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      await tx.audit({
        action: 'casework.removal-recorded',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { removalId: created.id, episodeNo: created.episodeNo, manner: input.manner },
      });
      return created;
    });
  }

  update(actor: ActorContext, removalId: string, input: RemovalInput, caps: readonly string[], ver?: number) {
    return this.editable(actor, removalId, caps, ['draft', 'returned'], async (tx, removal) => {
      assertVersion(removal.version, ver, 'removal'); // Increment 132 (F4 phase 1).
      if (input.childPersonId !== removal.childPersonId)
        throw new ValidationError('Record a separate removal for another child.');
      await validateRemoval(tx, this.codes, removal.caseId, input, this.defs);
      const legalCustody = await this.legalCustodyFor(
        tx,
        removal.caseId,
        removal.childPersonId,
        input.legalCustody,
      );
      return saveRemoval(tx, removal, removalColumns({ ...input, legalCustody }));
    });
  }

  /** The shelter care hearing (Q8-3): its date and three findings, until Court records hearings. */
  shelterHearing(
    actor: ActorContext,
    removalId: string,
    input: ShelterHearingInput,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.editable(
      actor,
      removalId,
      caps,
      ['draft', 'returned', 'submitted', 'in-care'],
      async (tx, removal) => {
        assertVersion(removal.version, expectedVersion, 'removal');
        if (new Date(`${input.shelterHearingOn}T00:00:00Z`) < startOfDay(removal.removedAt))
          throw new ValidationError('The shelter care hearing cannot be before the removal.', [
            { field: 'shelterHearingOn', code: 'BEFORE_REMOVAL', message: 'Before the removal date' },
          ]);
        const updated = await saveRemoval(tx, removal, { ...input });
        await tx.audit({
          action: 'casework.shelter-hearing-recorded',
          entityType: SERVICE_CASE_RECORD,
          entityId: removal.caseId,
          after: { removalId, ...input },
        });
        return updated;
      },
    );
  }

  submit(actor: ActorContext, removalId: string, caps: readonly string[]) {
    return this.editable(actor, removalId, caps, ['draft', 'returned'], async (tx, removal, caseNumber) => {
      const definition = await this.defs.workflowAt(tx, REMOVAL_WORKFLOW, removal.workflowVersion);
      const checks = await this.rules.checks(tx, removal);
      const plan = planTransition(
        definition,
        removal.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => checks.find((c) => c.key === g)?.met ?? false,
      );
      // Increment 242 (B4): the legal custody is the Court record's (the checklist made sure one exists).
      const court = await this.courtCustody(tx, removal.caseId, removal.childPersonId);
      const updated = await saveRemoval(tx, removal, {
        status: plan.to,
        submittedBy: actor.userId,
        ...(court ? { legalCustody: court } : {}),
      });
      await this.submitApproval(
        tx,
        removal,
        'casework.removal',
        `Removal · ${caseNumber}`,
        'removal-approval',
      );
      await tx.audit({
        action: 'casework.removal-submitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: removal.caseId,
        after: { removalId, status: plan.to },
      });
      return updated;
    });
  }

  /** Exit from care (FD 15 discharge): no placement may be waiting; the supervisor approves. */
  requestExit(actor: ActorContext, removalId: string, input: ExitInput, caps: readonly string[]) {
    return this.editable(actor, removalId, caps, ['in-care'], (tx, removal, caseNumber) =>
      this.requestExitIn(tx, removal, caseNumber, input, caps),
    );
  }

  /** The exit request inside an open unit of work (also used when an adoption is finalised). */
  async requestExitIn(
    tx: Tx,
    removal: RemovalRow,
    caseNumber: string,
    input: ExitInput,
    caps: readonly string[],
  ) {
    const actor = tx.actor;
    const removalId = removal.id;
    await assertCodes(tx, this.codes, [
      { field: 'exitReason', table: 'discharge-reason', value: input.exitReason },
      { field: 'transferAgency', table: 'transfer-agency', value: input.transferAgency ?? null },
    ]);
    if (input.exitReason === 'transfer' && !input.transferAgency)
      throw fieldError('transferAgency', 'REQUIRED', 'Choose the agency the child is transferred to.');
    const exitAt = parseInstant(input.exitAt, 'exitAt');
    if (exitAt > tx.now) throw fieldError('exitAt', 'IN_FUTURE', 'The exit date cannot be in the future.');
    const existing = await placements(tx, [removal.id]);
    const current = existing.find((p) => p.status === 'approved');
    if (exitAt < removal.removedAt || (current && exitAt < current.startAt))
      throw fieldError(
        'exitAt',
        'BEFORE_PLACEMENT',
        'The exit cannot be before the removal or the current placement.',
      );
    const pending = existing.some((p) => p.status === 'submitted');
    const away = (await arrangements(tx, [removal.id])).some((a) => !a.endAt);
    const definition = await this.defs.workflowAt(tx, REMOVAL_WORKFLOW, removal.workflowVersion);
    const plan = planTransition(
      definition,
      removal.status,
      'request-exit',
      { userId: actor.userId, roles: caps },
      (g) => (g === 'no-placement-pending' ? !pending : g === 'no-open-living-arrangement' ? !away : false),
    );
    const updated = await saveRemoval(tx, removal, {
      status: plan.to,
      exitAt,
      exitReason: input.exitReason,
      exitNote: input.note?.trim() || null,
      // The AFCARS exit transaction date: when the exit was entered (45 CFR 1355.44(g)(2)).
      exitRecordedAt: tx.now,
      exitTransferAgency: input.exitReason === 'transfer' ? (input.transferAgency ?? null) : null,
      submittedBy: actor.userId,
    });
    await this.submitApproval(
      tx,
      removal,
      'casework.removal-exit',
      `Exit from care · ${caseNumber}`,
      'exit-approval',
    );
    await tx.audit({
      action: 'casework.exit-requested',
      entityType: SERVICE_CASE_RECORD,
      entityId: removal.caseId,
      after: { removalId, exitReason: input.exitReason },
    });
    return updated;
  }

  private async decideRemoval(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const removal = await loadRemoval(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, REMOVAL_WORKFLOW, removal.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const plan = planTransition(definition, removal.status, action, actor);
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      await this.rules.assertCanApproveNow(tx, actor);
    }
    await saveRemoval(tx, removal, { status: plan.to, decidedBy: actor.userId, decisionNote: note ?? null });
    await tx.audit({
      action: `casework.removal-${action === 'approve' ? 'approved' : 'returned'}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: removal.caseId,
      after: { removalId: removal.id, status: plan.to, note },
    });
    if (action === 'approve') {
      await this.effects.approved(tx, removal);
      await this.listeners.removalApproved(tx, await this.cases.removalFacts(tx, removal.id));
    }
    if (action === 'approve')
      await tx.publish({
        name: CASEWORK_EVENTS.childRemoved,
        aggregateId: removal.caseId,
        payload: { removalId: removal.id, childPersonId: removal.childPersonId },
      });
  }

  private async decideExit(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const removal = await loadRemoval(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, REMOVAL_WORKFLOW, removal.workflowVersion);
    if (decision === 'return') {
      const plan = planTransition(definition, removal.status, 'reject-exit', actor);
      await saveRemoval(tx, removal, { status: plan.to, exitAt: null, exitReason: null, exitNote: null });
      await tx.audit({
        action: 'casework.exit-returned',
        entityType: SERVICE_CASE_RECORD,
        entityId: removal.caseId,
        after: { removalId: removal.id, note },
      });
      return;
    }
    const plan = planTransition(definition, removal.status, 'approve-exit', actor);
    assertCanApprove(definition, 'approve-exit', request.submittedBy, actor);
    await this.rules.assertCanApproveNow(tx, actor, 'casework.removal-exit');
    const current = (await placements(tx, [removal.id])).find((p) => p.status === 'approved');
    if (current)
      await savePlacement(tx, current, { status: 'ended', endAt: removal.exitAt, endReason: 'exit' });
    await saveRemoval(tx, removal, { status: plan.to, decidedBy: actor.userId, decisionNote: note ?? null });
    // Increment 266: the out-of-home program assignment ends with the removal.
    if (removal.exitAt) await this.effects.ended(tx, removal, removal.exitAt);
    await tx.audit({
      action: 'casework.exited-care',
      entityType: SERVICE_CASE_RECORD,
      entityId: removal.caseId,
      after: { removalId: removal.id, exitReason: removal.exitReason, note },
    });
    await this.listeners.removalEnded(tx, await this.cases.removalFacts(tx, removal.id));
    await tx.publish({
      name: CASEWORK_EVENTS.exitedCare,
      aggregateId: removal.caseId,
      payload: { removalId: removal.id, exitReason: removal.exitReason },
    });
  }

  private async submitApproval(
    tx: Tx,
    removal: RemovalRow,
    kind: string,
    title: string,
    timer: string,
  ): Promise<void> {
    const due = await caseworkHours(tx, this.defs, timer);
    await this.approvals.submit(tx, {
      subjectType: REMOVAL_RECORD,
      subjectId: removal.id,
      recordType: SERVICE_CASE_RECORD,
      recordId: removal.caseId,
      kind,
      title,
      summary: `Removal episode ${removal.episodeNo}`,
      dueAt: addHours(tx.now, due.hours),
    });
  }

  /**
   * Increment 242 (B4): the removal's legal custody. A value given (an integration) is kept; otherwise
   * it is read from the child's open Court legal custody record through `casework.removal-legal-custody`,
   * whose `other` row also covers a draft saved before the court record exists.
   */
  private async legalCustodyFor(
    tx: Tx,
    caseId: string,
    childPersonId: string,
    given: string | undefined,
  ): Promise<string> {
    if (given) return given;
    return (await this.courtCustody(tx, caseId, childPersonId)) ?? (await this.custodyFrom(tx, ''));
  }

  /** The legal custody the child's open Court record stands for, or null without one. */
  private async courtCustody(tx: Tx, caseId: string, childPersonId: string): Promise<string | null> {
    const open = (await this.court.openCustodyOnCase(tx, caseId)).find(
      (c) => c.childPersonId === childPersonId,
    );
    return open ? this.custodyFrom(tx, open.custodian) : null;
  }

  private async custodyFrom(tx: Tx, custodian: string): Promise<string> {
    // A tenant on a release before 242 has no table yet: the agency custody, as before.
    const row = (
      await this.defs
        .decide(tx, 'casework.removal-legal-custody', { custodian })
        .catch(() => ({ outputs: [] as Record<string, unknown>[] }))
    ).outputs[0];
    return String(row?.['legalCustody'] || 'agency');
  }

  /** Changes to a removal are made by the case's family worker while the case is open. */
  editable<T>(
    actor: ActorContext,
    removalId: string,
    caps: readonly string[],
    statuses: readonly string[],
    fn: (tx: Tx, removal: RemovalRow, caseNumber: string) => Promise<T>,
  ): Promise<T> {
    return this.uow.run(actor, async (tx) => {
      const { removal, caseNumber } = await this.editableIn(tx, removalId, caps, statuses);
      return fn(tx, removal, caseNumber);
    });
  }

  /** The same check inside an open transaction. */
  async editableIn(tx: Tx, removalId: string, caps: readonly string[], statuses: readonly string[]) {
    const removal = await loadRemoval(tx, removalId);
    const row = await loadCase(tx, removal.caseId);
    assertFamilyWorker(row, tx.actor.userId, caps);
    if (!statuses.includes(removal.status))
      throw new InvalidTransitionError('This removal cannot be changed in its current state.');
    return { removal, caseNumber: row.caseNumber };
  }
}
