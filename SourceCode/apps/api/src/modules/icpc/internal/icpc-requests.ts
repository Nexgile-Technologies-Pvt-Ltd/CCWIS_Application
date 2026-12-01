import { randomUUID } from 'node:crypto';
import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { icpcRequest } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { addBusinessDays } from '../../../common/business-days.js';
import { assertClosure, type ClosureInput, priorityClosure } from './icpc-closure.js';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertCanReadCase,
  assertNotSealedCase,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICPC_RECORD } from '../icpc.api.js';

export const WORKFLOW = 'icpc.outgoing';
export const REVIEW_KIND = 'icpc.outgoing-review';
export { priorityClosure };
/** Increment 180: the family worker sends a priority request to the compact administrator in time. */
export const PRIORITY_SUBMIT_TIMER = 'icpc-priority-submit';
export const PRIORITY_DECISION_TIMER = 'icpc-priority-decision';
const DOCUMENTS = 'icpc.required-documents';
/** The family worker's task on the case after a denial of this request (increment 61, Q49-3). */
export const denialReviewKey = (requestId: string) => `icpc-denial-review:${requestId}`;

/** Who completes the required-documents checklist (increment 61, Q49-2). */
export type ChecklistBy = 'worker' | 'administrator' | 'either';

/** An agency setting of `icpc.settings`. */
export async function icpcSetting(defs: DefinitionReader, tx: Tx, setting: string): Promise<string> {
  return String((await defs.decide(tx, 'icpc.settings', { setting })).outputs[0]?.['value'] ?? '');
}

export async function checklistBy(defs: DefinitionReader, tx: Tx): Promise<ChecklistBy> {
  const value = await icpcSetting(defs, tx, 'checklist-by');
  return value === 'administrator' || value === 'either' ? value : 'worker';
}

export type RequestRow = typeof icpcRequest.$inferSelect;
export interface ChecklistItem {
  readonly key: string;
  readonly completedOn: string | null;
  readonly documentId: string | null;
}

export interface NewRequest {
  readonly childPersonIds: readonly string[];
  readonly receivingState: string;
  readonly placementType: string;
  readonly resourceName?: string | undefined;
  readonly resourceAddress?: string | undefined;
}
export interface RequestDetails {
  readonly receivingState: string;
  readonly placementType: string;
  readonly resourceName: string | null;
  readonly resourceAddress: string | null;
}

/** The documents the placement type needs, with what the checklist has (FR8.99). */
export async function requiredDocuments(defs: DefinitionReader, tx: Tx, row: RequestRow) {
  const result = await defs.decide(tx, DOCUMENTS, { placementType: row.placementType });
  const list = (v: unknown) =>
    String(v ?? '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
  const keys = list(result.outputs[0]?.['documents']);
  // Increment 180: a priority request (Regulation No. 7) adds its documents (Form 101).
  if (row.priority)
    for (const k of list(await priorityClosure(defs, tx, 'priority-documents')))
      if (!keys.includes(k)) keys.push(k);
  const done = new Map(((row.checklist as ChecklistItem[] | null) ?? []).map((c) => [c.key, c]));
  return keys.map((key) => ({
    key,
    completedOn: done.get(key)?.completedOn ?? null,
    documentId: done.get(key)?.documentId ?? null,
  }));
}

/**
 * Outgoing ICPC requests, the family worker's side (flow `mn-wf-icpc-outgoing`; increment 49): one
 * request per child, siblings sharing a batch (FR8.102); details and the required-documents
 * checklist while it is a draft; submission blocked until the checklist and the receiving resource
 * are complete (FR8.99, FR8.100); closing when the placement ends, and reopening.
 */
@Injectable()
export class IcpcRequests {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  view(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, { oversight: ['icpc.request.approve'] });
      const rows = await tx.db
        .select()
        .from(icpcRequest)
        .where(eq(icpcRequest.caseId, caseId))
        .orderBy(desc(icpcRequest.createdAt));
      const requests = [];
      for (const r of rows) requests.push({ ...r, documents: await requiredDocuments(this.defs, tx, r) });
      return {
        canRequest: caps.includes('icpc.request.use') && !ctx.sealed && ctx.familyWorkerId === actor.userId,
        checklistBy: await checklistBy(this.defs, tx),
        requests,
      };
    });
  }

  create(actor: ActorContext, caseId: string, input: NewRequest, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.familyWorker(tx, actor, caseId, caps);
      const children = new Set(ctx.members.filter((m) => m.roles.includes('child')).map((m) => m.personId));
      const unknown = input.childPersonIds.filter((id) => !children.has(id));
      if (unknown.length || input.childPersonIds.length === 0) {
        const message = 'Choose children of this case.';
        throw new ValidationError(message, [{ field: 'childPersonIds', code: 'INVALID', message }]);
      }
      await this.assertDetails(tx, input);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const batchId = randomUUID();
      const created = [];
      for (const childPersonId of new Set(input.childPersonIds)) {
        const [row] = await tx.db
          .insert(icpcRequest)
          .values({
            agencyId: actor.agencyId,
            caseId,
            childPersonId,
            batchId,
            requestNumber: await this.numbering.next(tx, 'icpc'),
            receivingState: input.receivingState,
            placementType: input.placementType,
            resourceName: input.resourceName?.trim() || null,
            resourceAddress: input.resourceAddress?.trim() || null,
            status: definition.initial,
            workflowVersion: version,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();
        created.push(row!);
      }
      await tx.audit({
        action: 'icpc.requests-created',
        entityType: ICPC_RECORD,
        entityId: batchId,
        after: { caseId, numbers: created.map((r) => r.requestNumber), receivingState: input.receivingState },
      });
      return created;
    });
  }

  update(actor: ActorContext, id: string, input: RequestDetails, caps: readonly string[], expected?: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      assertVersion(row.version, expected, 'ICPC request'); // Increment 132 (F4 phase 1)
      await this.familyWorker(tx, actor, row.caseId, caps);
      this.assertDraft(row);
      await this.assertDetails(tx, input);
      await this.save(tx, row, {
        receivingState: input.receivingState,
        placementType: input.placementType,
        resourceName: input.resourceName?.trim() || null,
        resourceAddress: input.resourceAddress?.trim() || null,
      });
      await tx.audit({ action: 'icpc.request-updated', entityType: ICPC_RECORD, entityId: id, after: input });
      return this.load(tx, id);
    });
  }

  /**
   * Marks one required document complete (with the date and, optionally, the uploaded document).
   * Who may is the agency's choice (`icpc.settings` checklist-by): the family worker on a draft,
   * the compact administrator on a draft or a request under review, or either.
   */
  checklist(
    actor: ActorContext,
    id: string,
    key: string,
    item: { completedOn: string | null; documentId?: string | undefined },
    caps: readonly string[],
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      assertVersion(row.version, expected, 'ICPC request');
      const by = await checklistBy(this.defs, tx);
      const ctx = await this.cases.context(tx, row.caseId);
      const worker = caps.includes('icpc.request.use') && ctx.familyWorkerId === actor.userId;
      const admin = caps.includes('icpc.request.approve');
      if (!(by !== 'administrator' && worker) && !(by !== 'worker' && admin))
        throw new ForbiddenError(
          by === 'administrator'
            ? 'The compact administrator completes the document checklist.'
            : 'Only the family worker of this case completes the document checklist.',
        );
      assertNotSealedCase(ctx);
      const open = by !== 'worker' && admin ? ['draft', 'under-review'] : ['draft'];
      if (!open.includes(row.status))
        throw new InvalidTransitionError('The checklist of this request can no longer be changed.');
      const docs = await requiredDocuments(this.defs, tx, row);
      if (!docs.some((d) => d.key === key)) {
        const message = 'This document is not required for this placement type.';
        throw new ValidationError(message, [{ field: 'key', code: 'INVALID', message }]);
      }
      const checklist: ChecklistItem[] = [
        ...((row.checklist as ChecklistItem[] | null) ?? []).filter((c) => c.key !== key),
        ...(item.completedOn
          ? [{ key, completedOn: item.completedOn, documentId: item.documentId ?? null }]
          : []),
      ];
      await this.save(tx, row, { checklist });
      await tx.audit({
        action: 'icpc.checklist-updated',
        entityType: ICPC_RECORD,
        entityId: id,
        after: { key, ...item },
      });
      return this.load(tx, id);
    });
  }

  /** submit | close | reopen, by the family worker. */
  transition(
    actor: ActorContext,
    id: string,
    action: 'submit' | 'close' | 'reopen',
    reason: string | undefined,
    caps: readonly string[],
    /** Increment 180 (Form 100B): the closure reason and when the 100B was sent. */
    closure: ClosureInput = {},
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const ctx = await this.familyWorker(tx, actor, row.caseId, caps);
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      const docs = await requiredDocuments(this.defs, tx, row);
      // Q49-2: when the administrator completes the checklist, the worker submits without it.
      const by = await checklistBy(this.defs, tx);
      const complete = (by !== 'worker' || docs.every((d) => d.completedOn)) && Boolean(row.resourceName);
      const next = planTransition(
        definition,
        row.status,
        action,
        { userId: actor.userId, roles: caps },
        (g) => (g === 'documents-complete' ? complete : false),
      );
      if (action === 'close' && !reason?.trim())
        throw new ValidationError('Give the reason for closing the request.', []);
      if (action === 'close')
        await assertClosure(
          { defs: this.defs, codes: this.codes, calendar: this.calendar },
          tx,
          row,
          closure,
        );
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
        tx.now,
      );
      await this.save(tx, row, {
        status: next.to,
        ...(action === 'submit' ? { submittedBy: actor.userId, submittedAt: tx.now } : {}),
        ...(action === 'close'
          ? {
              closedOn: today,
              closeReason: reason!.trim(),
              closureReason: closure.closureReason ?? null,
              closureSentOn: closure.closureSentOn ?? null,
            }
          : {}),
        ...(action === 'reopen'
          ? {
              reopenCount: row.reopenCount + 1,
              closedOn: null,
              closeReason: null,
              closureReason: null,
              closureSentOn: null,
            }
          : {}),
      });
      if (action !== 'submit') await this.timers.satisfy(tx, row.caseId, denialReviewKey(row.id));
      // Increment 180: a priority request reached the compact administrator.
      if (action === 'submit') await this.timers.satisfy(tx, row.id, PRIORITY_SUBMIT_TIMER);
      if (action === 'submit') {
        const [child] = await this.persons.summaries(tx, [row.childPersonId]);
        await this.approvals.submit(tx, {
          subjectType: ICPC_RECORD,
          subjectId: row.id,
          recordType: ICPC_RECORD,
          recordId: row.id,
          kind: REVIEW_KIND,
          title: `ICPC request ${row.requestNumber} · ${ctx.caseNumber}`,
          summary: `${child ? `${child.givenName} ${child.familyName}` : 'Child'} to ${row.receivingState} (${row.placementType})`,
          // Increment 180: a priority request is sent on within Regulation No. 7's business days.
          dueAt: row.priority
            ? addBusinessDays(
                tx.now,
                Number(await priorityClosure(this.defs, tx, 'priority-send-business-days')) || 2,
                await this.calendar.timeZone(tx),
              )
            : addHours(tx.now, 120),
        });
      }
      await tx.audit({
        action: `icpc.request-${action === 'submit' ? 'submitted' : action === 'close' ? 'closed' : 'reopened'}`,
        entityType: ICPC_RECORD,
        entityId: id,
        after: { status: next.to, reason },
      });
      return this.load(tx, id);
    });
  }

  private async familyWorker(tx: Tx, actor: ActorContext, caseId: string, caps: readonly string[]) {
    const ctx = await this.cases.context(tx, caseId);
    if (!caps.includes('icpc.request.use') || ctx.familyWorkerId !== actor.userId)
      throw new ForbiddenError('Only the family worker of this case works its ICPC requests.');
    assertNotSealedCase(ctx);
    return ctx;
  }

  private assertDraft(row: RequestRow) {
    if (row.status !== 'draft') throw new ValidationError('Only a draft request can be changed.', []);
  }

  private async assertDetails(tx: Tx, input: { receivingState: string; placementType: string }) {
    await assertCodes(tx, this.codes, [
      { field: 'receivingState', table: 'us-state', value: input.receivingState },
      { field: 'placementType', table: 'icpc-placement-type', value: input.placementType },
    ]);
  }

  async load(tx: Tx, id: string): Promise<RequestRow> {
    const [row] = await tx.db.select().from(icpcRequest).where(eq(icpcRequest.id, id));
    if (!row) throw new NotFoundError('ICPC request not found');
    return row;
  }

  /** Increment 132 (F4 phase 1): compare-and-swap on the version, which every save bumps. */
  async save(tx: Tx, row: RequestRow, changes: Partial<RequestRow>) {
    const saved = await tx.db
      .update(icpcRequest)
      .set({ ...changes, version: row.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(icpcRequest.id, row.id), eq(icpcRequest.version, row.version)))
      .returning({ id: icpcRequest.id });
    if (!saved.length)
      throw new ConcurrencyConflictError('Someone else changed this ICPC request. Reload it and try again.');
  }
}
