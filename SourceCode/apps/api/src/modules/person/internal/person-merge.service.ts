import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { person, personMerge } from '@ccwis/db';
import type { Actor } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { MergeMove, MergePair, PersonMergeHandler } from '../../../common/person-repoint.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { documentSubjectMergeHandler } from '../../documents/documents.api.js';
import { formSubjectMergeHandler } from '../../forms/forms.api.js';
import {
  addHours,
  APPROVAL_DETAIL,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import {
  PERSON_EVENTS,
  PERSON_MERGE_KIND,
  PERSON_MERGE_PERMISSION,
  type PersonMergeRegistry,
} from '../person.api.js';
import { ownMergeHandler } from './person-merge-own.js';
import { PERSON_RECORD_SUBJECT } from './person-records.js';

export type MergeRow = typeof personMerge.$inferSelect;
type PersonRow = typeof person.$inferSelect;

export interface MergeInput {
  readonly survivorId: string;
  readonly mergedId: string;
  readonly reason: string;
}

const fieldError = (field: string, message: string) =>
  new ValidationError(message, [{ field, code: 'INVALID', message }]);

/**
 * Increment 158 (F5): person merge and unmerge. Product owner 2026-11-01: supervisors and
 * administrators merge (`person.person.merge`); a caseworker requests a merge, which a supervisor
 * approves in the approval inbox; every merge can be undone; the merge record lists every row moved.
 * Synchronous and atomic: every module's handler runs in the merging transaction.
 */
@Injectable()
export class PersonMergeService implements PersonMergeRegistry, OnModuleInit {
  private readonly handlers: PersonMergeHandler[] = [];

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly approvalRegistry: ApprovalRegistry,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {
    // The person module's own tables, and the modules person depends on (they cannot import it).
    this.register(ownMergeHandler);
    this.register(documentSubjectMergeHandler());
    this.register(formSubjectMergeHandler([PERSON_RECORD_SUBJECT]));
  }

  onModuleInit(): void {
    this.approvalRegistry.register({
      kinds: [PERSON_MERGE_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  register(handler: PersonMergeHandler): void {
    if (this.handlers.some((h) => h.module === handler.module))
      throw new Error(`Person merge handler for ${handler.module} registered twice`);
    this.handlers.push(handler);
  }

  /** Every `schema.table.column` a handler covers (the coverage test). */
  covered(): string[] {
    return this.handlers.flatMap((h) => h.columns);
  }

  /** A caseworker's request: it goes to the chosen supervisor (or any approver) in the inbox. */
  request(actor: ActorContext, input: MergeInput & { supervisorId?: string | undefined }) {
    return this.uow.run(actor, async (tx) => {
      const [survivor, merged] = await this.assertMergeable(tx, input);
      if (input.supervisorId) {
        const approvers = await this.users.withCapability(tx, PERSON_MERGE_PERMISSION);
        if (!approvers.some((u) => u.id === input.supervisorId))
          throw fieldError('supervisorId', 'Choose a supervisor who can merge person records.');
      }
      const row = await this.insert(tx, input, 'requested', input.supervisorId ?? null);
      await this.approvals.submit(tx, {
        subjectType: 'person.merge',
        subjectId: row.id,
        recordType: 'person',
        recordId: merged.id,
        kind: PERSON_MERGE_KIND,
        title: `Person merge · ${merged.personNumber} into ${survivor.personNumber}`,
        summary: `Merge ${name(merged)} (${merged.personNumber}) into ${name(survivor)} (${survivor.personNumber})`,
        dueAt: addHours(tx.now, 72),
        assignedTo: input.supervisorId ?? null,
        details: { [APPROVAL_DETAIL.comments]: input.reason },
      });
      await this.audit(tx, row, 'person.merge-requested', { reason: input.reason });
      return view(row);
    });
  }

  /** A supervisor's or administrator's merge, without a request. */
  merge(actor: ActorContext, input: MergeInput) {
    return this.uow.run(actor, async (tx) => {
      await this.assertMergeable(tx, input);
      const row = await this.insert(tx, input, 'merged', null);
      return view(await this.execute(tx, row, null));
    });
  }

  unmerge(actor: ActorContext, id: string, reason: string, expectedVersion: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this merge. Reload it.');
      if (row.status !== 'merged') throw new InvalidTransitionError('Only a merged record can be unmerged.');
      const [survivor] = await tx.db.select().from(person).where(eq(person.id, row.survivorId));
      if (survivor?.mergedIntoId)
        throw new InvalidTransitionError(
          'The surviving record was itself merged since. Unmerge that merge first.',
        );
      const [merged] = await tx.db.select().from(person).where(eq(person.id, row.mergedId));
      if (merged?.mergedIntoId !== row.survivorId)
        throw new InvalidTransitionError('This record is no longer merged into the survivor.');
      const moves = row.moves as MergeMove[];
      // Exact reverse order: the module that moved last restores first.
      const order = [...new Set(moves.map((m) => m.module))].reverse();
      for (const module of order) {
        const handler = this.handlers.find((h) => h.module === module);
        if (!handler) throw new Error(`No person merge handler for ${module}`);
        await handler.restore(
          tx,
          moves.filter((m) => m.module === module),
        );
      }
      await tx.db
        .update(person)
        .set({
          mergedIntoId: null,
          mergedAt: null,
          version: merged.version + 1,
          updatedAt: tx.now,
          updatedBy: actor.userId,
        })
        .where(eq(person.id, row.mergedId));
      const updated = await this.update(tx, row, {
        status: 'unmerged',
        unmergeReason: reason,
        unmergedBy: actor.userId,
        unmergedAt: tx.now,
      });
      await this.audit(tx, updated, 'person.unmerged', { reason, restored: moves.length });
      await tx.publish({
        name: PERSON_EVENTS.unmerged,
        aggregateId: row.mergedId,
        payload: { mergeId: row.id, survivorId: row.survivorId, mergedId: row.mergedId },
      });
      return view(updated);
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const row = await this.load(tx, request.subjectId);
    if (row.status !== 'requested')
      throw new InvalidTransitionError('This merge request was already decided.');
    if (decision === 'return') {
      const updated = await this.update(tx, row, { status: 'returned', decisionNote: note ?? null });
      await this.audit(tx, updated, 'person.merge-returned', { note });
      return;
    }
    if (!actor.roles.includes(PERSON_MERGE_PERMISSION))
      throw new ForbiddenError(
        'Only a supervisor or administrator who can merge person records approves this.',
      );
    await this.assertMergeable(tx, row, row.id);
    await this.execute(tx, row, note ?? null);
  }

  /** Runs every module's handler, marks the merged person and records the moves. */
  private async execute(tx: Tx, row: MergeRow, note: string | null): Promise<MergeRow> {
    const pair: MergePair = { survivorId: row.survivorId, mergedId: row.mergedId };
    const moves: MergeMove[] = [];
    for (const h of this.handlers) moves.push(...(await h.merge(tx, pair)));
    const [merged] = await tx.db.select().from(person).where(eq(person.id, row.mergedId));
    await tx.db
      .update(person)
      .set({
        mergedIntoId: row.survivorId,
        mergedAt: tx.now,
        version: (merged?.version ?? 0) + 1,
        updatedAt: tx.now,
        updatedBy: tx.actor.userId,
      })
      .where(eq(person.id, row.mergedId));
    const updated = await this.update(tx, row, {
      status: 'merged',
      decisionNote: note,
      mergedBy: tx.actor.userId,
      mergedAt: tx.now,
      moves,
    });
    await this.audit(tx, updated, 'person.merged', { moved: moves.length });
    await tx.audit({
      action: 'person.merge-survivor',
      entityType: 'person',
      entityId: row.survivorId,
      after: { mergeId: row.id, mergedId: row.mergedId },
    });
    await tx.publish({
      name: PERSON_EVENTS.merged,
      aggregateId: row.mergedId,
      payload: { mergeId: row.id, survivorId: row.survivorId, mergedId: row.mergedId },
    });
    return updated;
  }

  /** Two different, live, unsealed and unmerged people, with no other request waiting. */
  private async assertMergeable(
    tx: Tx,
    input: MergePair,
    ownRequestId?: string,
  ): Promise<[PersonRow, PersonRow]> {
    if (input.survivorId === input.mergedId)
      throw fieldError('mergedId', 'Choose two different people to merge.');
    const load = async (id: string, field: string) => {
      const [p] = await tx.db
        .select()
        .from(person)
        .where(and(eq(person.id, id), isNull(person.deletedAt)));
      if (!p) throw new NotFoundError('Person not found');
      if (p.sealedAt) throw fieldError(field, 'A sealed record cannot be merged.');
      if (p.mergedIntoId)
        throw fieldError(field, `${p.personNumber} was already merged into another record.`);
      return p;
    };
    const survivor = await load(input.survivorId, 'survivorId');
    const merged = await load(input.mergedId, 'mergedId');
    const pending = await tx.db
      .select({ id: personMerge.id })
      .from(personMerge)
      .where(
        and(
          eq(personMerge.status, 'requested'),
          isNull(personMerge.deletedAt),
          or(
            eq(personMerge.survivorId, input.survivorId),
            eq(personMerge.mergedId, input.survivorId),
            eq(personMerge.survivorId, input.mergedId),
            eq(personMerge.mergedId, input.mergedId),
          ),
        ),
      );
    if (pending.some((p) => p.id !== ownRequestId))
      throw new InvalidTransitionError('A merge request for one of these people is waiting for approval.');
    return [survivor, merged];
  }

  private async insert(tx: Tx, input: MergeInput, status: string, requestedTo: string | null) {
    const [row] = await tx.db
      .insert(personMerge)
      .values({
        agencyId: tx.actor.agencyId,
        survivorId: input.survivorId,
        mergedId: input.mergedId,
        status,
        reason: input.reason.trim(),
        requestedBy: tx.actor.userId,
        requestedAt: tx.now,
        requestedTo,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    if (!row) throw new Error('Insert returned nothing');
    return row;
  }

  private async load(tx: Tx, id: string): Promise<MergeRow> {
    const [row] = await tx.db
      .select()
      .from(personMerge)
      .where(and(eq(personMerge.id, id), isNull(personMerge.deletedAt)));
    if (!row) throw new NotFoundError('Merge not found');
    return row;
  }

  private async update(tx: Tx, row: MergeRow, changes: Partial<MergeRow>): Promise<MergeRow> {
    const [updated] = await tx.db
      .update(personMerge)
      .set({ ...changes, version: row.version + 1, updatedAt: tx.now, updatedBy: tx.actor.userId })
      .where(and(eq(personMerge.id, row.id), eq(personMerge.version, row.version)))
      .returning();
    if (!updated) throw new ConcurrencyConflictError('Someone else changed this merge. Reload it.');
    return updated;
  }

  private audit(tx: Tx, row: MergeRow, action: string, after: Record<string, unknown>) {
    return tx.audit({
      action,
      entityType: 'person',
      entityId: row.mergedId,
      after: { mergeId: row.id, survivorId: row.survivorId, ...after },
    });
  }
}

const name = (p: PersonRow) => `${p.givenName} ${p.familyName}`;

/** The merge as the API returns it (without the moves; see the history for their summary). */
export const view = (r: MergeRow) => ({
  id: r.id,
  version: r.version,
  survivorId: r.survivorId,
  mergedId: r.mergedId,
  status: r.status,
  reason: r.reason,
  requestedBy: r.requestedBy,
  requestedAt: r.requestedAt.toISOString(),
  requestedTo: r.requestedTo,
  decisionNote: r.decisionNote,
  mergedBy: r.mergedBy,
  mergedAt: r.mergedAt?.toISOString() ?? null,
  unmergeReason: r.unmergeReason,
  unmergedBy: r.unmergedBy,
  unmergedAt: r.unmergedAt?.toISOString() ?? null,
});
