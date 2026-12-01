import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { paPayment, purchaseAuthorization, vendor as vendorTable } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  assertCanReadCase,
  assertNotSealedCase,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { chainLevels, type LevelApproval } from './approval-chain.js';
import { financeCaseLink } from './finance-case.js';
import { remainingCents } from './pa-payments.js';
import { canDecideLevel, levelStatus, PA_OVERSIGHT, paSetting } from './purchase-levels.js';
import {
  type DecisionOptions,
  LEVEL_LABEL,
  PA_KIND,
  PA_WORKFLOW,
  type PurchaseDecision,
  PurchaseDecisions,
  type PurchaseRow,
} from './purchase-decisions.js';
import { purchaseHistory } from './purchase-history.js';
import { Vendors } from './vendors.js';

export { LEVEL_LABEL } from './purchase-decisions.js';

const CHAIN = 'finance.purchase-authorization-chain';

export interface PurchaseInput {
  readonly childPersonId?: string | undefined;
  readonly planItemId?: string | undefined;
  /** Free text, only when the agency does not require a vendor from the register. */
  readonly vendor?: string | undefined;
  /** Increment 168: the active vendor from the vendor register. */
  readonly vendorId?: string | undefined;
  readonly service: string;
  readonly amountCents: number;
  readonly neededOn?: string | undefined;
  /** Increment 168 (FD 14 image 1, Service Log Details): start and end dates and justification. */
  readonly startOn?: string | undefined;
  readonly endOn?: string | undefined;
  readonly justification?: string | undefined;
  /** Increment 186 (FIN-PA-1): the service log entry the purchase pays for. */
  readonly serviceLogId?: string | undefined;
  /** Increment 238 (OOH-42): Fiscal Category Code* on the request (setting `fiscal-category-at-request`). */
  readonly fiscalCategory?: string | undefined;
  /** Increment 238: the note to the case supervisor. */
  readonly supervisorNote?: string | undefined;
  /** Increment 238 (B13 SAVE): keep it as a saved request (invoices can be added) without sending it. */
  readonly save?: boolean | undefined;
}

export interface FundingInput {
  readonly fiscalCategory: string;
  readonly decision: ApprovalDecision;
  readonly note?: string | undefined;
}

/** Increment 238: the decision on the record page (supervisor, director, funding, payment). */
export interface RecordDecisionInput extends DecisionOptions {
  readonly decision: PurchaseDecision;
  readonly note?: string | undefined;
}

/**
 * Purchase authorizations (flex funds) for services in the case plan (reference FD 03 and FD 14;
 * increment 45). The family worker requests; the amount picks the chain of approval levels
 * (`finance.purchase-authorization-chain`); each level is a separate approval, and one person
 * approves at most one level. Increment 168: the vendor register, service dates and justification,
 * the fiscal category at the funding approval. Increment 238 (OOH-42..44): SAVE before sending (so
 * invoices can be uploaded), Fiscal Category Code* and the supervisor note on the request, the
 * decision on the record page with Deny and the chosen next approver, and the status labels.
 */
@Injectable()
export class PurchaseAuthorizations implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly vendors: Vendors,
    private readonly decisions: PurchaseDecisions,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [PA_KIND],
      decide: (tx, r, d, n, a) => this.decisions.decide(tx, r, d, n, a),
      link: financeCaseLink,
    });
  }

  view(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: PA_OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, caseId, caps),
      });
      const rows = await tx.db
        .select()
        .from(purchaseAuthorization)
        .where(eq(purchaseAuthorization.caseId, caseId))
        .orderBy(desc(purchaseAuthorization.createdAt));
      const canRequest =
        caps.includes('finance.pa.use') && !ctx.sealed && ctx.familyWorkerId === actor.userId;
      const ids = rows.flatMap((r) => [
        r.submittedBy ?? r.createdBy,
        r.assignedTo ?? '',
        ...((r.approvals as LevelApproval[] | null) ?? []).map((a) => a.by),
      ]);
      const names = await this.users.names(tx, [...new Set(ids.filter(Boolean))]);
      const extras = await this.extras(tx, rows);
      const authorizations = [];
      for (const r of rows) {
        const definition = await this.defs.workflowAt(tx, PA_WORKFLOW, r.workflowVersion);
        authorizations.push({
          ...r,
          nextLevel: r.status === 'submitted' ? (r.levels[r.approvedLevels] ?? null) : null,
          history: purchaseHistory(r, names, LEVEL_LABEL),
          // Increment 238 (B13): the status words, Vendor #, ACTUAL AMOUNT, the two read-only statuses.
          statusLabel: await this.decisions.statusLabel(tx, r),
          vendorNumber: (r.vendorId && extras.vendorNumbers.get(r.vendorId)) || null,
          actualCents: r.amountCents - remainingCents(r.amountCents, extras.payments.get(r.id) ?? []),
          fundingStatus: levelStatus(r, 'fiscal'),
          paymentStatus: levelStatus(r, 'payment'),
          assignedToName: r.assignedTo ? (names[r.assignedTo] ?? null) : null,
          canDecide: canDecideLevel(definition, r, actor.userId, caps, ctx.supervisorId),
        });
      }
      return {
        planActions: await this.cases.planActions(tx, caseId),
        // Increment 186 (FIN-PA-1): the service log entries a purchase can pay for.
        serviceLogs: await this.cases.serviceLogs(tx, caseId),
        canRequest,
        // Increment 168: the vendor register (request) and the fiscal supervisor's funding approval.
        vendors: canRequest ? await this.vendors.activeChoices(tx) : [],
        canFund: caps.includes('finance.pa.approve-fiscal'),
        // Increment 238 (OOH-42): the default supervisor note and whether the category is asked now.
        defaultSupervisorNote: await paSetting(this.defs, tx, 'default-supervisor-note'),
        fiscalCategoryAtRequest: (await paSetting(this.defs, tx, 'fiscal-category-at-request')) === 'yes',
        authorizations,
      };
    });
  }

  /** Vendor numbers and the invoices against each authorization (ACTUAL AMOUNT). */
  private async extras(tx: Tx, rows: readonly PurchaseRow[]) {
    const vendorIds = [...new Set(rows.flatMap((r) => r.vendorId ?? []))];
    const vendors = vendorIds.length
      ? await tx.db
          .select({ id: vendorTable.id, vendorNumber: vendorTable.vendorNumber })
          .from(vendorTable)
          .where(inArray(vendorTable.id, vendorIds))
      : [];
    const paid = rows.length
      ? await tx.db
          .select({
            purchaseAuthorizationId: paPayment.purchaseAuthorizationId,
            status: paPayment.status,
            amountCents: paPayment.amountCents,
          })
          .from(paPayment)
          .where(
            inArray(
              paPayment.purchaseAuthorizationId,
              rows.map((r) => r.id),
            ),
          )
      : [];
    const payments = new Map<string, { status: string; amountCents: number }[]>();
    for (const p of paid)
      payments.set(p.purchaseAuthorizationId, [...(payments.get(p.purchaseAuthorizationId) ?? []), p]);
    return { vendorNumbers: new Map(vendors.map((v) => [v.id, v.vendorNumber ?? ''])), payments };
  }

  request(actor: ActorContext, caseId: string, input: PurchaseInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      if (!caps.includes('finance.pa.use') || ctx.familyWorkerId !== actor.userId)
        throw new ForbiddenError('Only the family worker of this case requests purchases.');
      assertNotSealedCase(ctx);
      await this.check(tx, caseId, ctx.members, input);
      const vendor = await this.vendorOf(tx, input);
      const levels = await chainLevels(this.defs, tx, CHAIN, input.amountCents);
      const { definition, version } = await this.defs.currentWorkflow(tx, PA_WORKFLOW);
      const draft = Boolean(input.save) && definition.states.some((s) => s.key === 'draft');
      const [row] = await tx.db
        .insert(purchaseAuthorization)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId ?? null,
          planItemId: input.planItemId ?? null,
          vendor: vendor.name,
          vendorId: vendor.id,
          service: input.service.trim(),
          amountCents: input.amountCents,
          neededOn: input.neededOn ?? null,
          startOn: input.startOn ?? null,
          endOn: input.endOn ?? null,
          justification: input.justification?.trim() || null,
          serviceLogId: input.serviceLogId ?? null,
          fiscalCategory: input.fiscalCategory ?? null,
          supervisorNote: input.supervisorNote?.trim() || null,
          // Increment 186 (FD 14 image 1, FIN-PA-7): the Authorization ID from creation, as CJAMS.
          authorizationNumber: await this.numbering.next(tx, 'purchase-authorization'),
          status: draft ? 'draft' : definition.initial,
          workflowVersion: version,
          levels,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!draft) await this.decisions.submitLevel(tx, row!, ctx.caseNumber, 0, null);
      await tx.audit({
        action: draft ? 'finance.purchase-authorization-saved' : 'finance.purchase-authorization-requested',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { id: row!.id, amountCents: input.amountCents, levels, vendorId: vendor.id },
      });
      return { ...row!, statusLabel: await this.decisions.statusLabel(tx, row!) };
    });
  }

  /** The request's own checks: child, plan action, dates, service log entry and fiscal category. */
  private async check(
    tx: Tx,
    caseId: string,
    members: readonly { personId: string }[],
    input: PurchaseInput,
  ) {
    const bad = (field: string, message: string, code = 'INVALID') =>
      new ValidationError(message, [{ field, code, message }]);
    if (input.childPersonId && !members.some((m) => m.personId === input.childPersonId))
      throw bad('childPersonId', 'The child is not a member of this case.');
    if (input.planItemId) {
      const actions = await this.cases.planActions(tx, caseId);
      if (!actions.some((a) => a.id === input.planItemId))
        throw bad('planItemId', 'Choose an action of the current case plan.');
    }
    // Increment 238 (B13 Start Date*, End Date*).
    if (!input.startOn) throw bad('startOn', 'Enter the start date.', 'REQUIRED');
    if (!input.endOn) throw bad('endOn', 'Enter the end date.', 'REQUIRED');
    if (input.endOn < input.startOn) throw bad('endOn', 'The end date cannot be before the start date.');
    // Increment 186 (FIN-PA-1): the service log entry (Service ID) the purchase pays for.
    if (input.serviceLogId) {
      const logs = await this.cases.serviceLogs(tx, caseId);
      if (!logs.some((l) => l.id === input.serviceLogId))
        throw bad('serviceLogId', 'Choose a service logged on this case.');
    }
    // Increment 238 (OOH-42 Fiscal Category Code*): required now when the agency asks for it here.
    if (input.fiscalCategory)
      await assertCodes(tx, this.codes, [
        { field: 'fiscalCategory', table: 'fiscal-category', value: input.fiscalCategory },
      ]);
    else if ((await paSetting(this.defs, tx, 'fiscal-category-at-request')) === 'yes')
      throw bad('fiscalCategory', 'Choose the fiscal category code.', 'REQUIRED');
  }

  /** Increment 238 (Send for approval): a saved request goes to the case supervisor. */
  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.decisions.load(tx, id);
      const ctx = await this.cases.context(tx, row.caseId);
      if (ctx.familyWorkerId !== actor.userId)
        throw new ForbiddenError('Only the family worker of this case sends its requests.');
      assertNotSealedCase(ctx);
      const definition = await this.defs.workflowAt(tx, PA_WORKFLOW, row.workflowVersion);
      const step = planTransition(definition, row.status, 'submit', { userId: actor.userId, roles: caps });
      const [sent] = await tx.db
        .update(purchaseAuthorization)
        .set({ status: step.to, submittedBy: actor.userId, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(purchaseAuthorization.id, id))
        .returning();
      await this.decisions.submitLevel(tx, sent!, ctx.caseNumber, 0, null);
      await tx.audit({
        action: 'finance.purchase-authorization-requested',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { id, levels: row.levels },
      });
      return { id, status: step.to, statusLabel: await this.decisions.statusLabel(tx, sent!) };
    });
  }

  /**
   * Increment 238 (OOH-44): the decision on the record page — Approve (with the next approver,
   * the fiscal category at funding, the payment method at payment), Return or Deny.
   */
  decide(actor: ActorContext, id: string, input: RecordDecisionInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const pending = await this.approvals.pendingFor(tx, id);
      if (!pending) throw new InvalidTransitionError('Nothing is waiting for a decision here.');
      await this.approvals.resolve(
        tx,
        id,
        input.decision === 'approve' ? 'approve' : 'return',
        input.note,
        caps,
      );
      const request = { subjectId: id, submittedBy: pending.submittedBy } as PendingApproval;
      await this.decisions.decide(
        tx,
        request,
        input.decision,
        input.note,
        { userId: actor.userId, roles: caps },
        input,
      );
      const after = await this.decisions.load(tx, id);
      return {
        id,
        status: after.status,
        statusLabel: await this.decisions.statusLabel(tx, after),
        authorizationNumber: after.authorizationNumber,
      };
    });
  }

  /** Increment 238 (pick a user): who the next level can be sent to. */
  nextApprovers(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.decisions.load(tx, id);
      const ctx = await this.cases.context(tx, row.caseId);
      const definition = await this.defs.workflowAt(tx, PA_WORKFLOW, row.workflowVersion);
      if (!canDecideLevel(definition, row, actor.userId, caps, ctx.supervisorId))
        throw new ForbiddenError('Only the approver of the waiting level chooses who it goes to next.');
      return this.decisions.nextApprovers(tx, row, actor.userId);
    });
  }

  /**
   * Increment 168 (FD 14 image 1: Fiscal Category Code*, FUNDING APPROVED / DENY APPROVAL): the
   * fiscal supervisor sets the fiscal category code and decides the funding level on the record.
   */
  fund(actor: ActorContext, id: string, input: FundingInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.decisions.load(tx, id);
      if (row.status !== 'submitted' || row.levels[row.approvedLevels] !== 'fiscal')
        throw new InvalidTransitionError('This purchase is not waiting for the funding approval.');
      await assertCodes(tx, this.codes, [
        { field: 'fiscalCategory', table: 'fiscal-category', value: input.fiscalCategory },
      ]);
      const pending = await this.approvals.pendingFor(tx, id);
      if (!pending) throw new InvalidTransitionError('Nothing is waiting for a decision here.');
      await this.approvals.resolve(tx, id, input.decision, input.note, caps);
      const request = { subjectId: id, submittedBy: pending.submittedBy } as PendingApproval;
      await this.decisions.decide(
        tx,
        request,
        input.decision,
        input.note,
        { userId: actor.userId, roles: caps },
        { fiscalCategory: input.fiscalCategory },
      );
      const after = await this.decisions.load(tx, id);
      return { id, status: after.status, authorizationNumber: after.authorizationNumber };
    });
  }

  /** The worker withdraws a saved request or one still waiting for approval. */
  cancel(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.decisions.load(tx, id);
      const ctx = await this.cases.context(tx, row.caseId);
      if (ctx.familyWorkerId !== actor.userId)
        throw new ForbiddenError('Only the family worker of this case withdraws its requests.');
      assertNotSealedCase(ctx);
      const definition = await this.defs.workflowAt(tx, PA_WORKFLOW, row.workflowVersion);
      const step = planTransition(definition, row.status, 'cancel', { userId: actor.userId, roles: caps });
      if (step.to === row.status) throw new InvalidTransitionError('Nothing to withdraw.');
      await tx.db
        .update(purchaseAuthorization)
        .set({ status: step.to, assignedTo: null, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(purchaseAuthorization.id, id));
      await this.approvals.cancelFor(tx, id);
      await tx.audit({
        action: 'finance.purchase-authorization-cancelled',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { id },
      });
      return { id, status: step.to };
    });
  }

  /** The vendor named: from the register, or free text when the agency allows it (`require-vendor`). */
  private async vendorOf(tx: Tx, input: PurchaseInput): Promise<{ id: string | null; name: string }> {
    if (input.vendorId) {
      const v = await this.vendors.active(tx, input.vendorId);
      return { id: v.id, name: v.legalName };
    }
    const r = await this.defs.decide(tx, 'finance.vendor-settings', { setting: 'require-vendor' });
    const name = input.vendor?.trim() ?? '';
    if (String(r.outputs[0]?.['value'] ?? '') === 'yes' || name.length < 2) {
      const message = 'Choose the vendor from the vendor list.';
      throw new ValidationError(message, [{ field: 'vendorId', code: 'REQUIRED', message }]);
    }
    return { id: null, name };
  }
}
