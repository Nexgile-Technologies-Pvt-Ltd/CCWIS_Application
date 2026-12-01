import { ValidationError } from '@ccwis/contracts';
import { icpcRequest } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { desc } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  listableCases,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { addBusinessDays } from '../../../common/business-days.js';
import { agencyHolidays, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICPC_EVENTS, ICPC_RECORD } from '../icpc.api.js';
import {
  checklistBy,
  denialReviewKey,
  icpcSetting,
  IcpcRequests,
  PRIORITY_DECISION_TIMER,
  priorityClosure,
  type RequestRow,
  REVIEW_KIND,
  requiredDocuments,
  WORKFLOW,
} from './icpc-requests.js';

interface Communication {
  readonly at: string;
  readonly by: string;
  readonly direction: 'sent' | 'received';
  readonly note: string;
}

/**
 * Outgoing ICPC requests, the state compact administrator's side (flow `mn-wf-icpc-outgoing`;
 * increment 49): the review that approves a request for transmission (or returns it to the
 * worker's draft), the receiving state's decision, communications with the receiving state, and a
 * resend that keeps the history (FR8.112, FR8.113). Sending publishes `icpc.Request.Sent` for the
 * NEICE adapter; none is configured yet, so transmission itself is manual.
 */
@Injectable()
export class IcpcAdministration implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly requests: IcpcRequests,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [REVIEW_KIND], decide: (tx, r, d, n, a) => this.review(tx, r, d, n, a) });
  }

  /** Every request past the draft, newest first, with the child and the case. */
  list(actor: ActorContext, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const sent = (
        await tx.db.select().from(icpcRequest).orderBy(desc(icpcRequest.updatedAt)).limit(300)
      ).filter((r) => r.status !== 'draft' || r.submittedAt);
      // Increment 139: requests of cases in the administrator's icpc.request.approve scope, not
      // sealed or restricted.
      const cases = await listableCases(
        this.cases,
        tx,
        caps,
        ['icpc.request.approve'],
        sent.map((r) => r.caseId),
      );
      const rows = sent.filter((r) => cases.has(r.caseId));
      const by = await checklistBy(this.defs, tx);
      const people = new Map(
        (await this.persons.summaries(tx, [...new Set(rows.map((r) => r.childPersonId))])).map((p) => [
          p.id,
          p,
        ]),
      );
      const out = [];
      for (const r of rows) {
        const child = people.get(r.childPersonId);
        out.push({
          ...r,
          caseNumber: cases.get(r.caseId)?.caseNumber ?? '',
          childName: child ? `${child.givenName} ${child.familyName}` : 'Unknown person',
          childBirthDate: child?.birthDate ?? null,
          documents: await requiredDocuments(this.defs, tx, r),
          checklistBy: by,
        });
      }
      return out;
    });
  }

  private async review(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await this.requests.load(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    if (decision === 'approve') {
      assertCanApprove(definition, 'send', request.submittedBy, actor);
      // Q49-2: whoever completes it, the checklist is complete before the request is sent.
      if (!(await requiredDocuments(this.defs, tx, row)).every((d) => d.completedOn))
        throw new ValidationError('Complete the required documents before sending the request.', []);
      const next = planTransition(definition, row.status, 'send', actor);
      await this.requests.save(tx, row, { status: next.to, sentAt: tx.now, sendCount: row.sendCount + 1 });
      await this.publishSent(tx, row);
      // Increment 180 (Regulation No. 7): the receiving state decides a priority request in time.
      if (row.priority) await this.priorityDecisionTimer(tx, row, actor.userId);
    } else {
      if (!note?.trim()) throw new ValidationError('Give the reason for returning the request.', []);
      const next = planTransition(definition, row.status, 'return', actor);
      await this.requests.save(tx, row, { status: next.to, decisionNote: note.trim() });
    }
    await tx.audit({
      action: decision === 'approve' ? 'icpc.request-sent' : 'icpc.request-returned',
      entityType: ICPC_RECORD,
      entityId: row.id,
      after: { note },
    });
  }

  /** The receiving state's decision on the placement. */
  decide(
    actor: ActorContext,
    id: string,
    input: { outcome: 'approved' | 'denied'; decisionOn: string; note: string },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.requests.load(tx, id);
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      const action = input.outcome === 'approved' ? 'receiving-approved' : 'receiving-denied';
      const next = planTransition(definition, row.status, action, { userId: actor.userId, roles: caps });
      const sentOn = row.sentAt
        ? new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(row.sentAt)
        : null;
      if (sentOn && input.decisionOn < sentOn)
        throw new ValidationError('The decision cannot be before the request was sent.', [
          {
            field: 'decisionOn',
            code: 'INVALID',
            message: 'The decision cannot be before the request was sent.',
          },
        ]);
      await this.requests.save(tx, row, {
        status: next.to,
        decisionOn: input.decisionOn,
        decisionNote: input.note.trim(),
        communications: this.logged(
          row,
          actor.userId,
          tx.now,
          'received',
          `Decision: ${input.outcome}. ${input.note.trim()}`,
        ),
      });
      await this.timers.satisfy(tx, row.id, PRIORITY_DECISION_TIMER);
      // Q49-3: the agency may ask the family worker to review the plans after a denial.
      if (input.outcome === 'denied' && (await icpcSetting(this.defs, tx, 'denial-review')) === 'yes') {
        const ctx = await this.cases.context(tx, row.caseId);
        const days = Number(await icpcSetting(this.defs, tx, 'denial-review-days')) || 10;
        await this.timers.start(tx, {
          // The task opens the case, where the plans are.
          recordType: SERVICE_CASE_RECORD,
          recordId: row.caseId,
          key: denialReviewKey(row.id),
          label: `Review the case plan and placement plan after the ICPC denial · ${row.requestNumber}`,
          dueAt: addHours(tx.now, days * 24),
          ...(ctx.familyWorkerId ? { ownerUserId: ctx.familyWorkerId } : {}),
          ruleRef: 'icpc.settings#denial-review',
        });
      }
      await tx.audit({
        action: `icpc.receiving-${input.outcome}`,
        entityType: ICPC_RECORD,
        entityId: id,
        after: input,
      });
      return this.requests.load(tx, id);
    });
  }

  /** Sends the request again (e.g. after a correction asked for by the receiving state). */
  resend(actor: ActorContext, id: string, note: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.requests.load(tx, id);
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      planTransition(definition, row.status, 'resend', { userId: actor.userId, roles: caps });
      await this.requests.save(tx, row, {
        sentAt: tx.now,
        sendCount: row.sendCount + 1,
        communications: this.logged(row, actor.userId, tx.now, 'sent', `Resent. ${note.trim()}`),
      });
      await this.publishSent(tx, row);
      await tx.audit({
        action: 'icpc.request-resent',
        entityType: ICPC_RECORD,
        entityId: id,
        after: { note },
      });
      return this.requests.load(tx, id);
    });
  }

  /** Logs a communication with the receiving state. */
  communicate(actor: ActorContext, id: string, input: { direction: 'sent' | 'received'; note: string }) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.requests.load(tx, id);
      if (!['sent', 'approved', 'denied'].includes(row.status))
        throw new ValidationError('Communications are logged once the request is sent.', []);
      await this.requests.save(tx, row, {
        communications: this.logged(row, actor.userId, tx.now, input.direction, input.note.trim()),
      });
      await tx.audit({
        action: 'icpc.communication-logged',
        entityType: ICPC_RECORD,
        entityId: id,
        after: input,
      });
      return this.requests.load(tx, id);
    });
  }

  private async priorityDecisionTimer(tx: Tx, row: RequestRow, ownerUserId: string) {
    const days = Number(await priorityClosure(this.defs, tx, 'priority-decision-business-days')) || 20;
    const zone = await this.calendar.timeZone(tx);
    await this.timers.start(tx, {
      recordType: ICPC_RECORD,
      recordId: row.id,
      key: PRIORITY_DECISION_TIMER,
      label: `Receiving state's decision on the priority request due · ${row.requestNumber}`,
      dueAt: addBusinessDays(tx.now, days, zone, await agencyHolidays(tx, this.codes)),
      ownerUserId,
      ruleRef: 'icpc.priority-closure#priority-decision-business-days (ICPC Regulation No. 7)',
    });
  }

  private logged(row: RequestRow, by: string, at: Date, direction: 'sent' | 'received', note: string) {
    return [
      ...((row.communications as Communication[] | null) ?? []),
      { at: at.toISOString(), by, direction, note },
    ];
  }

  private async publishSent(tx: Tx, row: RequestRow) {
    await tx.publish({
      name: ICPC_EVENTS.requestSent,
      aggregateId: row.id,
      payload: {
        requestNumber: row.requestNumber,
        receivingState: row.receivingState,
        sendCount: row.sendCount + 1,
      },
    });
  }
}
