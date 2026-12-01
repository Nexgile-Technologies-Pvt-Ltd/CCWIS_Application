import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { purchaseAuthorization } from '@ccwis/db';
import { type Actor, planTransition, type WorkflowDefinition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  assertNotSealedCase,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { decideLevel, type LevelApproval } from './approval-chain.js';

export const PA_WORKFLOW = 'finance.purchase-authorization';
export const PA_KIND = 'finance.purchase-authorization';
const STATUS_TABLE = 'finance.purchase-authorization-status';

export const LEVEL_LABEL: Record<string, string> = {
  supervisor: 'case supervisor',
  manager: 'program manager',
  director: 'agency director',
  fiscal: 'funding approval',
  payment: 'payment approval',
};

/** Increment 238 (OOH-44): Approve, Return, or Deny (the request ends; it cannot be sent again). */
export type PurchaseDecision = 'approve' | 'return' | 'deny';

/** Increment 238: what the decider adds on the record page. */
export interface DecisionOptions {
  /** The user the next level goes to (Send for finance approval, pick a user); none: everyone. */
  readonly assignTo?: string | undefined;
  /** The funding approval may set or correct the fiscal category code. */
  readonly fiscalCategory?: string | undefined;
  /** The payment approval names the payment method (e.g. Check). */
  readonly paymentMethod?: string | undefined;
}

export type PurchaseRow = typeof purchaseAuthorization.$inferSelect;

export interface Approver {
  readonly id: string;
  readonly name: string;
  readonly unit: string | null;
}

/**
 * The decision on a purchase authorization's waiting level (increments 45, 168, 238), shared by
 * the approval inbox (the registry handler) and the record page. Increment 238: Deny, the chosen
 * next approver, the payment approval level with its payment method, and the status label from
 * `finance.purchase-authorization-status`. One person decides at most one level; the requester
 * never decides (decideLevel and the approval queue).
 */
@Injectable()
export class PurchaseDecisions {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  async load(tx: Tx, id: string): Promise<PurchaseRow> {
    const [row] = await tx.db.select().from(purchaseAuthorization).where(eq(purchaseAuthorization.id, id));
    if (!row) throw new NotFoundError('Purchase authorization not found');
    return row;
  }

  /** The status the screens show (e.g. "Forwarded to case supervisor"), from the status table. */
  async statusLabel(tx: Tx, row: Pick<PurchaseRow, 'status' | 'levels' | 'approvedLevels'>) {
    const level = row.status === 'submitted' ? (row.levels[row.approvedLevels] ?? '') : '';
    const r = await this.defs.decide(tx, STATUS_TABLE, { status: row.status, level });
    return String(r.outputs[0]?.['label'] ?? row.status);
  }

  async submitLevel(tx: Tx, row: PurchaseRow, caseNumber: string, index: number, assignedTo: string | null) {
    const level = row.levels[index]!;
    await this.approvals.submit(tx, {
      subjectType: PA_KIND,
      subjectId: row.id,
      recordType: SERVICE_CASE_RECORD,
      recordId: row.caseId,
      kind: PA_KIND,
      title: `Purchase authorization (${LEVEL_LABEL[level] ?? level}) · ${caseNumber}`,
      summary: `${row.service} · ${row.vendor} · $${(row.amountCents / 100).toFixed(2)}`.slice(0, 120),
      dueAt: addHours(tx.now, 72),
      assignedTo,
      // Increment 156 (CJAMS PURCHASE AUTH ID).
      ...(row.authorizationNumber ? { details: { reference: row.authorizationNumber } } : {}),
    });
  }

  /**
   * Who the level after the waiting one can be sent to: holders of that level's approver roles,
   * never the decider, the requester or anyone who already approved this request.
   */
  async nextApprovers(tx: Tx, row: PurchaseRow, deciderId: string) {
    const level = row.status === 'submitted' ? (row.levels[row.approvedLevels + 1] ?? null) : null;
    if (!level) return { level: null, approvers: [] as Approver[] };
    const definition = await this.defs.workflowAt(tx, PA_WORKFLOW, row.workflowVersion);
    return { level, approvers: await this.holders(tx, definition, level, row, deciderId) };
  }

  private async holders(
    tx: Tx,
    definition: WorkflowDefinition,
    level: string,
    row: PurchaseRow,
    deciderId: string,
  ): Promise<Approver[]> {
    const roles =
      definition.transitions.find((t) => t.action === `approve-${level}`)?.approval?.approverRoles ?? [];
    const excluded = new Set([
      deciderId,
      row.submittedBy ?? row.createdBy,
      ...((row.approvals as LevelApproval[] | null) ?? []).map((a) => a.by),
    ]);
    const seen = new Map<string, Approver>();
    for (const role of roles)
      for (const u of await this.users.withCapability(tx, role))
        if (!excluded.has(u.id)) seen.set(u.id, { id: u.id, name: u.displayName, unit: u.unit ?? null });
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async decide(
    tx: Tx,
    request: PendingApproval,
    decision: PurchaseDecision,
    note: string | undefined,
    actor: Actor,
    opts: DecisionOptions = {},
  ) {
    const row = await this.load(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, PA_WORKFLOW, row.workflowVersion);
    const current = row.levels[row.approvedLevels];
    // Q45-2: the supervisor level belongs to the case's own supervisor.
    if (current === 'supervisor') {
      const ctx = await this.cases.context(tx, row.caseId);
      if (ctx.supervisorId !== actor.userId)
        throw new ForbiddenError("Only the case's own supervisor approves at the supervisor level.");
      assertNotSealedCase(ctx);
    }
    const fiscalCategory = await this.checked(tx, 'fiscalCategory', 'fiscal-category', opts.fiscalCategory);
    const paymentMethod = await this.checked(tx, 'paymentMethod', 'pa-payment-method', opts.paymentMethod);
    const values = {
      fiscalCategory: fiscalCategory ?? row.fiscalCategory,
      paymentMethod: (current === 'payment' ? paymentMethod : null) ?? row.paymentMethod,
    };
    if (decision === 'approve') this.assertLevelFacts(current, values);
    if (decision === 'deny' && !note?.trim()) {
      const message = 'Give the reason for denying the request.';
      throw new ValidationError(message, [{ field: 'note', code: 'REQUIRED', message }]);
    }
    const step = decideLevel(
      definition,
      row,
      decision === 'approve' ? 'approve' : 'return',
      note,
      actor,
      request.submittedBy,
      tx.now,
    );
    const status = decision === 'deny' ? this.denyStatus(definition, row.status, actor) : step.status;
    const { level, last } = step;
    const next = decision === 'approve' && !last ? row.levels[step.approvedLevels]! : null;
    const assignedTo = next
      ? await this.assignee(tx, definition, next, row, actor.userId, opts.assignTo)
      : null;
    // Increment 186: the number is issued at creation; a request from before keeps the old rule.
    const number =
      decision === 'approve' && last && !row.authorizationNumber
        ? await this.numbering.next(tx, 'purchase-authorization')
        : null;
    const approvals =
      decision === 'approve'
        ? step.approvals
        : [
            ...step.approvals,
            { level, by: actor.userId, at: tx.now.toISOString(), note: note ?? null, returned: true },
          ];
    await tx.db
      .update(purchaseAuthorization)
      .set({
        status,
        approvedLevels: step.approvedLevels,
        approvals,
        authorizationNumber: number ?? row.authorizationNumber,
        decisionNote: decision === 'approve' ? row.decisionNote : (note ?? null),
        ...values,
        assignedTo,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(purchaseAuthorization.id, row.id));
    if (next) {
      const ctx = await this.cases.context(tx, row.caseId);
      await this.submitLevel(tx, row, ctx.caseNumber, step.approvedLevels, assignedTo);
    }
    const outcome = decision === 'approve' ? (last ? 'approved' : 'level-approved') : `${status}`;
    await tx.audit({
      action: `finance.purchase-authorization-${outcome}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { id: row.id, level, authorizationNumber: number, note, ...values, assignedTo },
    });
    // Increment 249 (OOH-44): the approver's toast is the request's new status, from the status
    // table ("Forwarded to funding approval", "Forwarded to agency director", "Approved").
    if (decision !== 'approve') return undefined;
    return {
      toast: await this.statusLabel(tx, { status, levels: row.levels, approvedLevels: step.approvedLevels }),
    };
  }

  /** The funding approval needs the fiscal category code; the payment approval the payment method. */
  private assertLevelFacts(
    level: string | undefined,
    values: { fiscalCategory: string | null; paymentMethod: string | null },
  ) {
    const missing = (field: string, message: string) =>
      new ValidationError(message, [{ field, code: 'REQUIRED', message }]);
    if (level === 'fiscal' && !values.fiscalCategory)
      throw missing(
        'fiscalCategory',
        'Set the fiscal category code on the purchase before approving the funding.',
      );
    if (level === 'payment' && !values.paymentMethod)
      throw missing('paymentMethod', 'Choose the payment method before approving the payment.');
  }

  private async checked(tx: Tx, field: string, table: string, value: string | undefined) {
    if (!value) return null;
    await assertCodes(tx, this.codes, [{ field, table, value }]);
    return value;
  }

  private denyStatus(definition: WorkflowDefinition, status: string, actor: Actor): string {
    if (!definition.transitions.some((t) => t.action === 'deny'))
      throw new InvalidTransitionError('This request cannot be denied; return it instead.');
    return planTransition(definition, status, 'deny', actor).to;
  }

  /** The chosen next approver, checked against the level's approvers (none chosen: everyone). */
  private async assignee(
    tx: Tx,
    definition: WorkflowDefinition,
    level: string,
    row: PurchaseRow,
    deciderId: string,
    chosen: string | undefined,
  ): Promise<string | null> {
    if (!chosen) return null;
    const allowed = await this.holders(tx, definition, level, row, deciderId);
    if (!allowed.some((a) => a.id === chosen)) {
      const message = `Send it to someone who approves the ${LEVEL_LABEL[level] ?? level} level and has not decided this request.`;
      throw new ValidationError(message, [{ field: 'assignTo', code: 'INVALID', message }]);
    }
    return chosen;
  }
}
