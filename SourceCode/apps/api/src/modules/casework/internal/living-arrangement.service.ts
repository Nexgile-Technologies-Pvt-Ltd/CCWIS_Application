import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { livingArrangement, removalEpisode } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertVersion } from '../../../common/zod-body.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { LIVING_ARRANGEMENT_TABLE, SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';
import {
  type ArrangementDetails,
  type ArrangementRule,
  assertNoFamilyOverlap,
  validateArrangement,
} from './living-arrangement-form.js';
import { LivingArrangementApprovals, reportTimer } from './living-arrangement-approval.js';
import { RemovalService } from './removal.service.js';
import { fieldError, type LivingArrangementRow, loadRemoval, parseInstant } from './removal.store.js';

const LIVING_ARRANGEMENT_WORKFLOW = 'casework.living-arrangement';

/**
 * Increment 229: the end of an arrangement being corrected. Before 229 a return closed the
 * arrangement by setting its end to its start; such an end is cleared when it is corrected or sent
 * again, as a return no longer ends it.
 */
function openEnd(row: LivingArrangementRow): Date | null {
  if (row.status === 'returned' && row.endAt && row.endAt.getTime() === row.startAt.getTime()) return null;
  return row.endAt;
}

/** `YYYY-MM-DD` of an instant in the agency's time zone. */
function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
}

export interface ArrangementInput {
  readonly type: string;
  readonly startAt: string;
  readonly note?: string | undefined;
  /** Increment 176: the child, when recorded on the case rather than on a removal. */
  readonly childPersonId?: string | undefined;
  readonly primaryCaregiverPersonId?: string | undefined;
  readonly secondaryCaregiverPersonId?: string | undefined;
  readonly details?: ArrangementDetails | undefined;
}

/**
 * Living arrangements (data model §2.7; increments 9, 176; FD 15 ¶204-282): recorded by the family
 * worker on the service case, with or without a removal (¶207), and approved by the supervisor
 * (`casework.living-arrangement` needsApproval, on by default). Arrangements of one family may not
 * overlap. A runaway starts the missing-child report timer; an approved hospitalization type adds a
 * hospitalization to the child's health history, ended with the stay.
 */
@Injectable()
export class LivingArrangementService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly removals: RemovalService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly approvals: LivingArrangementApprovals,
  ) {}

  /** On a removal (the child in care), as before increment 176. */
  start(actor: ActorContext, removalId: string, input: ArrangementInput, caps: readonly string[]) {
    return this.removals.editable(actor, removalId, caps, ['in-care'], (tx, removal, caseNumber) =>
      this.create(tx, removal.caseId, caseNumber, removal.childPersonId, removal, input),
    );
  }

  /** On the case for a child of it: linked to the child's removal in care when there is one (FD 15 ¶207). */
  startOnCase(actor: ActorContext, caseId: string, input: ArrangementInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open') throw new InvalidTransitionError('The case is not open.');
      const child = (await members(tx, caseId)).find((m) => m.personId === input.childPersonId);
      if (!input.childPersonId || !child?.roles.includes('child'))
        throw fieldError('childPersonId', 'NOT_A_CHILD', 'Choose a child who is a member of this case.');
      const [removal] = await tx.db
        .select()
        .from(removalEpisode)
        .where(
          and(
            eq(removalEpisode.caseId, caseId),
            eq(removalEpisode.childPersonId, input.childPersonId),
            inArray(removalEpisode.status, ['in-care', 'exit-requested']),
          ),
        );
      return this.create(tx, caseId, row.caseNumber, input.childPersonId, removal ?? null, input);
    });
  }

  private async create(
    tx: Tx,
    caseId: string,
    caseNumber: string,
    childPersonId: string,
    removal: { id: string; removedAt: Date } | null,
    input: ArrangementInput,
  ) {
    const actor = tx.actor;
    const { startAt, details } = await this.prepare(tx, caseId, childPersonId, removal, input, null);
    const [created] = await tx.db
      .insert(livingArrangement)
      .values({
        agencyId: actor.agencyId,
        caseId,
        episodeId: removal?.id ?? null,
        childPersonId,
        type: input.type,
        startAt,
        note: input.note?.trim() || null,
        primaryCaregiverPersonId: input.primaryCaregiverPersonId ?? null,
        secondaryCaregiverPersonId: input.secondaryCaregiverPersonId ?? null,
        details,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning();
    if (!created) throw new Error('Insert returned nothing');
    const raw = (await this.defs.decide(tx, LIVING_ARRANGEMENT_TABLE, { type: input.type })).outputs[0] ?? {};
    const hours = Number(raw['reportHours'] ?? 0);
    if (hours > 0)
      await this.timers.start(tx, {
        recordType: SERVICE_CASE_RECORD,
        recordId: caseId,
        key: reportTimer(created.id),
        label: `${String(raw['reportLabel'])} · ${caseNumber}`,
        dueAt: addHours(startAt, hours),
        ownerUserId: actor.userId,
        ruleRef: `${LIVING_ARRANGEMENT_TABLE}#${input.type}`,
      });
    // The supervisor approves first when the agency says so; the health record waits for it (FD 15 ¶280).
    if (raw['needsApproval'] === true) await this.approvals.submit(tx, created, caseNumber);
    else await this.approvals.recordHealth(tx, created, childPersonId);
    await tx.audit({
      action: 'casework.living-arrangement-started',
      entityType: SERVICE_CASE_RECORD,
      entityId: caseId,
      after: { removalId: removal?.id ?? null, arrangementId: created.id, type: input.type },
    });
    const [fresh] = await tx.db.select().from(livingArrangement).where(eq(livingArrangement.id, created.id));
    return fresh ?? created;
  }

  /**
   * The checks of a new or changed arrangement (codes, caregivers, start, the type's rule and fields,
   * no overlap within the type's family), and its details with the derived Type of Hospitalization.
   * `existing` is the arrangement being changed (left out of the overlap check).
   */
  private async prepare(
    tx: Tx,
    caseId: string,
    childPersonId: string,
    removal: { removedAt: Date } | null,
    input: ArrangementInput,
    existing: { id: string; endAt: Date | null } | null,
  ): Promise<{ startAt: Date; details: ArrangementDetails }> {
    await assertCodes(tx, this.codes, [
      { field: 'type', table: 'living-arrangement-type', value: input.type },
    ]);
    const people = await members(tx, caseId);
    for (const [field, id] of [
      ['primaryCaregiverPersonId', input.primaryCaregiverPersonId],
      ['secondaryCaregiverPersonId', input.secondaryCaregiverPersonId],
    ] as const)
      if (id && (id === childPersonId || !people.some((p) => p.personId === id)))
        throw fieldError(field, 'NOT_A_CAREGIVER', 'Choose a caregiver who is a member of this case.');
    const startAt = parseInstant(input.startAt, 'startAt');
    if (startAt > tx.now) throw fieldError('startAt', 'IN_FUTURE', 'The start cannot be in the future.');
    if (removal && startAt < removal.removedAt)
      throw fieldError('startAt', 'BEFORE_REMOVAL', 'The start cannot be before the removal.');
    if (existing?.endAt && existing.endAt < startAt)
      throw fieldError('startAt', 'AFTER_END', 'The start cannot be after the end.');
    const rule = await this.ruleOf(tx, input.type);
    await validateArrangement(tx, this.codes, rule, input.details ?? {});
    await assertNoFamilyOverlap(
      tx,
      childPersonId,
      rule.overlapFamily,
      async (t) => (await this.ruleOf(tx, t)).overlapFamily,
      startAt,
      existing?.endAt ?? null,
      existing?.id,
    );
    // Increment 184 (OOH-51): the derived Type of Hospitalization comes from the rule, not the body.
    const details: ArrangementDetails = { ...(input.details ?? {}) };
    if (details.hospitalization) {
      const { type: _ignored, ...h } = details.hospitalization;
      details.hospitalization = rule.hospitalizationType ? { ...h, type: rule.hospitalizationType } : h;
    }
    return { startAt, details };
  }

  /**
   * Increment 229 (OOH-D-42, Q-6): the family worker corrects an arrangement still in Review or
   * returned by the supervisor (workflow action `edit`). The child stays; the type may change except
   * between types with different report timers (a runaway's report). Every check of a new
   * arrangement runs again, the overlap check leaving this one out. A record in Review stays in the
   * supervisor's queue and is approved as changed.
   */
  update(
    actor: ActorContext,
    id: string,
    input: Omit<ArrangementInput, 'childPersonId'>,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expectedVersion, 'living arrangement');
      const { definition } = await this.defs.currentWorkflow(tx, LIVING_ARRANGEMENT_WORKFLOW);
      planTransition(definition, row.status, 'edit', { userId: actor.userId, roles: caps });
      const child = await this.childOf(tx, row);
      const before = await this.approvals.rule(tx, row.type);
      const after = await this.approvals.rule(tx, input.type);
      if (Number(before['reportHours'] ?? 0) !== Number(after['reportHours'] ?? 0))
        throw fieldError(
          'type',
          'TYPE_CHANGE',
          'This type has a different report deadline. Record a new living arrangement instead.',
        );
      const endAt = openEnd(row);
      const removal = row.episodeId ? await loadRemoval(tx, row.episodeId) : null;
      const { startAt, details } = await this.prepare(tx, row.caseId, child, removal, input, {
        id: row.id,
        endAt,
      });
      const updated = await this.save(tx, row, {
        type: input.type,
        startAt,
        endAt,
        note: input.note?.trim() || null,
        primaryCaregiverPersonId: input.primaryCaregiverPersonId ?? null,
        secondaryCaregiverPersonId: input.secondaryCaregiverPersonId ?? null,
        details,
      });
      await tx.audit({
        action: 'casework.living-arrangement-updated',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { arrangementId: id, type: input.type, status: row.status },
      });
      return updated;
    });
  }

  /**
   * Increment 229 (OOH-D-42): a returned arrangement sent to the supervisor again (workflow action
   * `resubmit`). The overlap check runs again, as other arrangements may have been recorded since.
   */
  resubmit(actor: ActorContext, id: string, caps: readonly string[], expectedVersion?: number) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expectedVersion, 'living arrangement');
      const { definition } = await this.defs.currentWorkflow(tx, LIVING_ARRANGEMENT_WORKFLOW);
      planTransition(definition, row.status, 'resubmit', { userId: actor.userId, roles: caps });
      const child = await this.childOf(tx, row);
      const endAt = openEnd(row);
      const rule = await this.ruleOf(tx, row.type);
      await assertNoFamilyOverlap(
        tx,
        child,
        rule.overlapFamily,
        async (t) => (await this.ruleOf(tx, t)).overlapFamily,
        row.startAt,
        endAt,
        row.id,
      );
      const saved = await this.save(tx, row, { endAt, decisionNote: null });
      const c = await loadCase(tx, row.caseId);
      await this.approvals.submit(tx, saved, c.caseNumber);
      await tx.audit({
        action: 'casework.living-arrangement-resubmitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { arrangementId: id, type: row.type },
      });
      const [fresh] = await tx.db.select().from(livingArrangement).where(eq(livingArrangement.id, id));
      return fresh ?? saved;
    });
  }

  private async childOf(tx: Tx, row: LivingArrangementRow): Promise<string> {
    if (row.childPersonId) return row.childPersonId;
    if (row.episodeId) return (await loadRemoval(tx, row.episodeId)).childPersonId;
    throw new NotFoundError('The child of this living arrangement was not found.');
  }

  private async ruleOf(tx: Tx, type: string): Promise<ArrangementRule> {
    const out = (await this.defs.decide(tx, LIVING_ARRANGEMENT_TABLE, { type })).outputs[0] ?? {};
    return {
      overlapFamily: String(out['overlapFamily'] ?? ''),
      relationshipRequired: out['relationshipRequired'] === true,
      healthRecordType: String(out['healthRecordType'] ?? ''),
      hospitalizationType: String(out['hospitalizationType'] ?? ''),
    };
  }

  /** The missing-child report to law enforcement and the clearinghouse satisfies the timer. */
  recordReport(
    actor: ActorContext,
    id: string,
    input: { reportedAt: string; reference: string },
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expectedVersion, 'living arrangement'); // Increment 132 (F4 phase 1).
      const reportedAt = parseInstant(input.reportedAt, 'reportedAt');
      if (reportedAt > tx.now)
        throw fieldError('reportedAt', 'IN_FUTURE', 'The report time cannot be in the future.');
      if (reportedAt < row.startAt)
        throw fieldError('reportedAt', 'BEFORE_START', 'The report cannot be before the child went missing.');
      const updated = await this.save(tx, row, { reportedAt, reportReference: input.reference.trim() });
      await this.timers.satisfy(tx, row.caseId, reportTimer(row.id));
      await tx.audit({
        action: 'casework.missing-child-reported',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { arrangementId: id, reference: input.reference.trim() },
      });
      return updated;
    });
  }

  end(
    actor: ActorContext,
    id: string,
    input: { endAt: string; note?: string | undefined },
    caps: readonly string[],
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      if (row.endAt) throw new InvalidTransitionError('This living arrangement has already ended.');
      const endAt = parseInstant(input.endAt, 'endAt');
      if (endAt > tx.now) throw fieldError('endAt', 'IN_FUTURE', 'The end cannot be in the future.');
      if (endAt < row.startAt)
        throw fieldError('endAt', 'BEFORE_START', 'The end cannot be before the start.');
      const note = [row.note, input.note?.trim()].filter(Boolean).join('\n') || null;
      const updated = await this.save(tx, row, { endAt, note });
      const rule =
        (await this.defs.decide(tx, LIVING_ARRANGEMENT_TABLE, { type: row.type })).outputs[0] ?? {};
      if (rule['endClosesReport'] === true) await this.timers.satisfy(tx, row.caseId, reportTimer(row.id));
      if (row.healthRecordId && row.childPersonId)
        await this.persons.endHealthEvent(
          tx,
          row.childPersonId,
          row.healthRecordId,
          localDate(endAt, await this.calendar.timeZone(tx)),
        );
      await tx.audit({
        action: 'casework.living-arrangement-ended',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { arrangementId: id, type: row.type },
      });
      return updated;
    });
  }

  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: LivingArrangementRow) => Promise<T>,
  ): Promise<T> {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(livingArrangement).where(eq(livingArrangement.id, id));
      if (!row) throw new NotFoundError('Living arrangement not found');
      // The family worker of the open case; on a removal, while the child is in care.
      if (row.episodeId)
        await this.removals.editableIn(tx, row.episodeId, caps, ['in-care', 'exit-requested']);
      else {
        const c = await loadCase(tx, row.caseId);
        assertFamilyWorker(c, actor.userId, caps);
        if (c.status !== 'open') throw new InvalidTransitionError('The case is not open.');
      }
      return fn(tx, row);
    });
  }

  private async save(tx: Tx, current: LivingArrangementRow, changes: Partial<LivingArrangementRow>) {
    const [row] = await tx.db
      .update(livingArrangement)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(livingArrangement.id, current.id), eq(livingArrangement.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this record. Reload it.');
    return row;
  }
}
