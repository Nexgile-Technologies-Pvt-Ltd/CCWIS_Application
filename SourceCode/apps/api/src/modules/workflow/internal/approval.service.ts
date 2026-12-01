import { assertMayDecide } from './approval-rules.js';
import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
} from '@ccwis/contracts';
import { approvalRequest } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, ne } from 'drizzle-orm';
import { inScope } from '../../../common/access-scope.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  APPROVAL_DECIDE,
  type ApprovalUnits,
  APPROVAL_DETAIL,
  type ApprovalRecordColumns,
  DEFINITION_READER,
  type DefinitionReader,
  type ApprovalDecision,
  type ApprovalHandler,
  type ApprovalOutcome,
  type ApprovalRegistry,
  type ApprovalTrailRow,
  type PendingApproval,
  type SubjectPermissions,
  type RecordFacts,
  recordLink,
  WORKFLOW_EVENTS,
} from '../workflow.api.js';
import { approvalPayload } from './queue-services.js';
import { APPROVAL_24H_RULE, type ApprovalWithin, approvalWithin } from './approval-urgency.js';
import { APPROVAL_WORDING_RULE, type ApprovalWording, approvalWording } from './approval-wording.js';
import type { DecisionTable } from '@ccwis/engine-rules';

export interface ApprovalView {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly title: string;
  readonly summary: string;
  readonly submittedBy: string;
  readonly submittedAt: string;
  readonly dueAt: string | null;
  /** True when the current user submitted it: they cannot approve it (PR3). */
  readonly ownSubmission: boolean;
  readonly assignedTo: string | null;
  readonly assignedToMe: boolean;
  readonly link: string;
  /** Increment 94 (CJAMS inbox): the tab and event description from `work.inbox-groups`. */
  readonly group: string;
  readonly event: string;
  readonly submittedByName: string;
  readonly assignedToName: string | null;
  /** History only: approved or returned, by whom and when, with the note. */
  readonly status?: string;
  readonly decidedByName?: string | null;
  readonly decidedAt?: string | null;
  readonly note?: string | null;
  /**
   * Increment 156 (CJAMS approval inbox columns): the record's case and intake numbers, head of
   * household, received date, service type and sub type (from the owning module), and the
   * submitter's purchase authorization id, assessment template (sub type) and comments.
   */
  readonly columns: ApprovalRecordColumns | null;
  readonly reference: string | null;
  readonly subType: string | null;
  readonly comments: string | null;
  /**
   * Increment 202 (A-12): the decision is needed within the hours `work.approval-24h` gives for
   * this item (its kind, assessment template and result), with the reason and the deadline; null
   * when the rule gives none. Shown as the inbox's "24 hour approval" flag.
   */
  readonly within: ApprovalWithin | null;
  /**
   * Increment 243 (OOH-31): the record the decision is about, so a screen can open its own review
   * (the placement review reads `casework/placements/:id/review`, under the record's read rule).
   */
  readonly subjectType: string;
  readonly subjectId: string;
  /**
   * Increment 249 (spec part B, Q-A4): the inbox's words for this kind's decision, from
   * `work.approval-decisions` (Reject / Return to worker / Return, the confirmation word, the
   * toasts); null when the tenant has no such table.
   */
  readonly wording: ApprovalWording | null;
}

/** How far back "All approval records" goes. */
const HISTORY_DAYS = 90;

type Row = typeof approvalRequest.$inferSelect;

const toPending = (r: Row): PendingApproval => ({
  id: r.id,
  version: r.version,
  subjectType: r.subjectType,
  subjectId: r.subjectId,
  recordType: r.recordType,
  recordId: r.recordId,
  kind: r.kind,
  title: r.title,
  summary: r.summary,
  submittedBy: r.submittedBy,
  submittedAt: r.submittedAt,
  ...(r.dueAt ? { dueAt: r.dueAt } : {}),
});

/** Increment 202: a pending row against `work.approval-24h`, from the template and result it carries. */
const withinOf = (rule: DecisionTable | null, r: Row) => {
  const details = (r.details as Record<string, string> | null) ?? {};
  return approvalWithin(rule, {
    kind: r.kind,
    template: details[APPROVAL_DETAIL.template] ?? '',
    result: details[APPROVAL_DETAIL.result] ?? '',
    submittedAt: r.submittedAt,
  });
};

/** One approval queue for every approval type (D1-1); the owning module applies the decision. */
@Injectable()
export class ApprovalService implements ApprovalRegistry, RecordFacts {
  private readonly handlers = new Map<string, ApprovalHandler>();
  private readonly units = new Map<string, ApprovalUnits>();
  /** Increment 231: the handlers guarding each subject type's approval trail. */
  private readonly guards = new Map<string, ApprovalHandler[]>();

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  register(handler: ApprovalHandler): void {
    for (const kind of handler.kinds) {
      if (this.handlers.has(kind)) throw new Error(`Approval kind ${kind} registered twice`);
      this.handlers.set(kind, handler);
    }
    // Increment 231: the subject types whose trail this handler guards.
    if (handler.canReadSubject && !handler.subjectTypes?.length)
      throw new Error(`Approval kinds ${handler.kinds.join(', ')}: canReadSubject needs subjectTypes`);
    if (handler.canReadSubject)
      for (const type of handler.subjectTypes!)
        this.guards.set(type, [...(this.guards.get(type) ?? []), handler]);
  }

  /**
   * Increment 231 (OOH-D-32): every request sent for approval on one subject (a placement, a living
   * arrangement), oldest first, with who decided it, when and why. Only for a user the subject's own
   * module lets read the subject: every handler guarding the subject type must answer true, and a
   * subject type nobody guards has no trail (fail closed). The approver data scope of the inbox does
   * not apply here; the subject's read rule does. Items of kinds hidden from this user (QA reviews)
   * are left out.
   */
  async trail(
    actor: ActorContext,
    subjectType: string,
    subjectId: string,
    permissions: SubjectPermissions,
  ): Promise<ApprovalTrailRow[]> {
    const guards = this.guards.get(subjectType) ?? [];
    if (!guards.length) throw new NotFoundError('This kind of record has no approval trail.');
    return this.uow.run(actor, async (tx) => {
      for (const guard of guards)
        if (!(await guard.canReadSubject!(tx, { subjectType, subjectId }, permissions)))
          throw new ForbiddenError('You do not have access to this record.');
      const rows = await tx.db
        .select()
        .from(approvalRequest)
        .where(and(eq(approvalRequest.subjectType, subjectType), eq(approvalRequest.subjectId, subjectId)))
        .orderBy(asc(approvalRequest.submittedAt), asc(approvalRequest.id))
        .limit(200);
      const shown = this.shown(rows, [...(permissions?.keys() ?? [])]);
      const ids = shown
        .flatMap((r) => [r.submittedBy, r.assignedTo, r.decidedBy])
        .filter((x): x is string => !!x);
      const names = await this.users.names(tx, [...new Set(ids)]);
      const name = (id: string) => names[id] ?? 'Unknown user';
      return shown.map((r): ApprovalTrailRow => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        status: r.status,
        requestedAt: r.submittedAt.toISOString(),
        requestedByName: name(r.submittedBy),
        assignedToName: r.assignedTo ? name(r.assignedTo) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decidedByName: r.decidedBy ? name(r.decidedBy) : null,
        justification: (r.details as Record<string, string> | null)?.[APPROVAL_DETAIL.comments] || r.summary,
        note: r.note,
        version: r.version,
      }));
    });
  }

  /** ApprovalUnitsRegistry (increment 141): a record type's org units, from the owning module. */
  registerUnits(units: ApprovalUnits): void {
    for (const type of units.recordTypes) {
      if (this.units.has(type)) throw new Error(`Approval units for ${type} registered twice`);
      this.units.set(type, units);
    }
  }

  /**
   * Increment 141: the items whose record is in the approver's `workflow.approval.decide` scope, and
   * those sent to them. Agency scope (the product default) keeps every item.
   */
  private async inScope(tx: Tx, rows: readonly Row[]): Promise<Row[]> {
    const byType = new Map<string, string[]>();
    for (const r of rows)
      if (this.units.has(r.recordType))
        byType.set(r.recordType, [...(byType.get(r.recordType) ?? []), r.recordId]);
    const unitOf = new Map<string, string | null>();
    for (const [type, ids] of byType)
      for (const [id, unit] of await this.units.get(type)!.unitsOf(tx, [...new Set(ids)]))
        unitOf.set(`${type}|${id}`, unit);
    return rows.filter(
      (r) =>
        r.assignedTo === tx.actor.userId ||
        !this.units.has(r.recordType) ||
        inScope(tx.actor.access, APPROVAL_DECIDE, unitOf.get(`${r.recordType}|${r.recordId}`) ?? null),
    );
  }

  /** Increment 163: leaves out the kinds whose handler does not show them to this user (QA reviews). */
  private shown(rows: readonly Row[], granted: readonly string[]): Row[] {
    return rows.filter((r) => this.handlers.get(r.kind)?.visibleTo?.(granted) ?? true);
  }

  pending(actor: ActorContext, granted: readonly string[] = []): Promise<ApprovalView[]> {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select()
        .from(approvalRequest)
        .where(eq(approvalRequest.status, 'pending'))
        .orderBy(asc(approvalRequest.submittedAt))
        .limit(500);
      return this.views(
        tx,
        actor,
        (await this.inScope(tx, this.shown(rows, granted))).slice(0, 200),
        granted,
      );
    });
  }

  /** Increment 94 (CJAMS "All approval records"): decisions of the last 90 days, newest first. */
  history(actor: ActorContext, granted: readonly string[] = []): Promise<ApprovalView[]> {
    return this.uow.run(actor, async (tx) => {
      const since = new Date(tx.now.getTime() - HISTORY_DAYS * 86_400_000);
      const rows = await tx.db
        .select()
        .from(approvalRequest)
        .where(and(ne(approvalRequest.status, 'pending'), gte(approvalRequest.decidedAt, since)))
        .orderBy(desc(approvalRequest.decidedAt))
        .limit(500);
      return this.views(
        tx,
        actor,
        (await this.inScope(tx, this.shown(rows, granted))).slice(0, 200),
        granted,
      );
    });
  }

  private async views(tx: Tx, actor: ActorContext, rows: Row[], granted: readonly string[]) {
    const ids = rows
      .flatMap((r) => [r.submittedBy, r.assignedTo, r.decidedBy])
      .filter((x): x is string => !!x);
    const names = await this.users.names(tx, [...new Set(ids)]);
    const groups = new Map<string, { group: string; event: string }>();
    // Increment 117: the event can depend on the subject (a case request's kind), so key by both.
    const key = (r: Row) => `${r.kind}|${r.subjectType}`;
    for (const r of rows) {
      if (groups.has(key(r))) continue;
      const out =
        (await this.defs.decide(tx, 'work.inbox-groups', { kind: r.kind, subject: r.subjectType }))
          .outputs[0] ?? {};
      groups.set(key(r), { group: String(out['group'] ?? 'other'), event: String(out['event'] ?? '') });
    }
    const columns = await this.columnsOf(tx, rows);
    const urgency = await this.urgencyRule(tx);
    const wordingRule = await this.optionalRule(tx, APPROVAL_WORDING_RULE);
    return rows.map((r): ApprovalView => {
      const g = groups.get(key(r)) ?? { group: 'other', event: '' };
      const detail = (k: string) => (r.details as Record<string, string> | null)?.[k] || null;
      return {
        id: r.id,
        version: r.version,
        kind: r.kind,
        title: r.title,
        summary: r.summary,
        submittedBy: r.submittedBy,
        submittedAt: r.submittedAt.toISOString(),
        dueAt: r.dueAt?.toISOString() ?? null,
        ownSubmission: r.submittedBy === actor.userId,
        assignedTo: r.assignedTo,
        assignedToMe: r.assignedTo === actor.userId,
        link:
          this.handlers.get(r.kind)?.link?.(r.recordId, granted, r) ?? recordLink(r.recordType, r.recordId),
        group: g.group,
        event: g.event || r.title.split(' · ')[0] || r.kind,
        submittedByName: names[r.submittedBy] ?? 'Unknown user',
        assignedToName: r.assignedTo ? (names[r.assignedTo] ?? 'Unknown user') : null,
        columns: columns.get(`${r.recordType}|${r.recordId}`) ?? null,
        reference: detail(APPROVAL_DETAIL.reference),
        subType: detail(APPROVAL_DETAIL.subType),
        comments: detail(APPROVAL_DETAIL.comments),
        within: r.status === 'pending' ? withinOf(urgency, r) : null,
        subjectType: r.subjectType,
        subjectId: r.subjectId,
        wording: approvalWording(wordingRule, r.kind),
        ...(r.status === 'pending'
          ? {}
          : {
              status: r.status,
              decidedByName: r.decidedBy ? (names[r.decidedBy] ?? 'Unknown user') : null,
              decidedAt: r.decidedAt?.toISOString() ?? null,
              note: r.note,
            }),
      };
    });
  }

  /** Increment 202: the 24-hour rule, read once per list; a tenant without it shows no flags. */
  private urgencyRule(tx: Tx) {
    return this.optionalRule(tx, APPROVAL_24H_RULE);
  }

  /** A rule read once per list, or null when the tenant does not have it (increments 202, 249). */
  private async optionalRule(tx: Tx, key: string) {
    try {
      return await this.defs.rule(tx, key);
    } catch (err) {
      if (err instanceof NotFoundError) return null;
      throw err;
    }
  }

  /** RecordFacts (increment 162): a record's unit, from the module that owns the record type. */
  async unitOf(tx: Tx, recordType: string, recordId: string): Promise<string | null> {
    const units = this.unitsFor(recordType);
    return units ? ((await units.unitsOf(tx, [recordId])).get(recordId) ?? null) : null;
  }

  /** A CPS case is `investigation` on timers and approvals, `investigation.case` on assignments. */
  private unitsFor(recordType: string): ApprovalUnits | undefined {
    return (
      this.units.get(recordType) ??
      (recordType === 'investigation.case' ? this.units.get('investigation') : undefined)
    );
  }

  /** RecordFacts (increment 162): the record's number (labels, else the case number column). */
  async labelOf(tx: Tx, recordType: string, recordId: string): Promise<string | null> {
    const units = this.unitsFor(recordType);
    if (units?.labelsOf) return (await units.labelsOf(tx, [recordId])).get(recordId) ?? null;
    if (units?.columnsOf) return (await units.columnsOf(tx, [recordId])).get(recordId)?.caseNumber ?? null;
    return null;
  }

  /** Increment 156: each row's record columns from the module that owns the record type. */
  private async columnsOf(tx: Tx, rows: readonly Row[]): Promise<Map<string, ApprovalRecordColumns>> {
    const byType = new Map<string, Set<string>>();
    for (const r of rows)
      if (this.units.get(r.recordType)?.columnsOf)
        byType.set(r.recordType, (byType.get(r.recordType) ?? new Set()).add(r.recordId));
    const out = new Map<string, ApprovalRecordColumns>();
    for (const [type, ids] of byType)
      for (const [id, c] of await this.units.get(type)!.columnsOf!(tx, [...ids])) out.set(`${type}|${id}`, c);
    return out;
  }

  decide(
    actor: ActorContext,
    id: string,
    decision: ApprovalDecision,
    note: string | undefined,
    expectedVersion: number,
    capabilities: readonly string[],
  ): Promise<{ id: string; status: string } & ApprovalOutcome> {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(approvalRequest).where(eq(approvalRequest.id, id));
      if (!row) throw new NotFoundError('Approval not found');
      if (row.status !== 'pending') throw new InvalidTransitionError('This item has already been decided');
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this item. Reload it.');
      assertMayDecide(row, decision, note, actor.userId, capabilities);
      // Increment 141: only an item of the approver's area, or one sent to them.
      if (!(await this.inScope(tx, [row])).length)
        throw new ForbiddenError('This item is outside your area.');
      if (decision === 'approve' && row.submittedBy === actor.userId) {
        throw new ForbiddenError('You cannot approve something you submitted.');
      }
      const handler = this.handlers.get(row.kind);
      if (!handler) throw new InvalidTransitionError(`No handler for approval kind ${row.kind}`);
      // Increment 229 (OOH-D-47): what the handler tells the approver, returned with the decision.
      const outcome = await handler.decide(tx, toPending(row), decision, note, {
        userId: actor.userId,
        roles: capabilities,
      });
      const status = decision === 'approve' ? 'approved' : 'returned';
      const [updated] = await tx.db
        .update(approvalRequest)
        .set({
          status,
          decision,
          note: note ?? null,
          decidedBy: actor.userId,
          decidedAt: tx.now,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(approvalRequest.id, id), eq(approvalRequest.version, row.version)))
        .returning({ id: approvalRequest.id, status: approvalRequest.status });
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this item. Reload it.');
      await tx.audit({
        action: `approval.${status}`,
        entityType: row.recordType,
        entityId: row.recordId,
        after: { kind: row.kind, title: row.title, note },
      });
      await tx.publish({
        name: WORKFLOW_EVENTS.approvalDecided,
        aggregateId: row.id,
        // Increment 162: with the record type, submitter and title, so the submitter is told.
        payload: { ...approvalPayload(row), status },
      });
      // Increment 249: and the handler's own toast (a purchase authorization's next status).
      return {
        ...updated,
        ...(outcome?.message ? { message: outcome.message, link: outcome.link } : {}),
        ...(outcome?.toast ? { toast: outcome.toast } : {}),
      };
    });
  }
}
