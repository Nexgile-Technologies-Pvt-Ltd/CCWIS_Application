import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { iveDetermination } from '@ccwis/db';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  REMOVAL_LISTENER_BINDING,
  type RemovalListenerBinding,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { assertIveOversight, IVE_APPROVE, IVE_ASSIGN } from './ive-access.js';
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
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import {
  IVE_RECORD,
  IVE_REDETERMINATION_FORM,
  IVE_WORKFLOW,
  IVE_WORKSHEET_FORM,
  type IveFunding,
} from '../eligibility.api.js';
import { type ClaimMonth, claimableIn } from './ive-claiming.js';
import { IveEvaluator } from './ive-evaluator.js';
import { IveInherited } from './ive-inherited.js';
import { IvePeriodSync, REDETERMINATION_KEY, TIMER_KEY } from './ive-period-sync.js';
import {
  assertNotIncomplete,
  assertSigned,
  determinationChecks,
  formOptions,
  type Signed,
  signaturesRequired,
} from './ive-settings.js';

export type DeterminationRow = typeof iveDetermination.$inferSelect;
export type { Signed };

/**
 * Title IV-E foster care determinations (model2.json `ive-foster-care-eligibility`, FD 11;
 * increment 13; CJAMS steps, periods, signatures and episode end from increment 170). Opened when a
 * removal is approved; assigned by the IV-E supervisor; determined by the specialist from the case,
 * the court orders and the worksheet; signed and sent; signed and approved by the IV-E supervisor.
 */
@Injectable()
export class IveService implements IveFunding, OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(REMOVAL_LISTENER_BINDING) private readonly removals: RemovalListenerBinding,
    private readonly evaluator: IveEvaluator,
    private readonly inherited: IveInherited,
    readonly periods: IvePeriodSync,
  ) {}

  onModuleInit(): void {
    this.removals.addRemovalListener({
      removalApproved: (tx, facts) => this.periods.open(tx, facts),
      // Increment 188 (IVE-FC-1): the episode opens once the child is removed and placed.
      placementApproved: (tx, facts) => this.periods.open(tx, facts),
      removalEnded: (tx, facts) => this.periods.episodeEnded(tx, facts),
    });
    this.registry.register({
      kinds: ['eligibility.ive-determination'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  async fundingFor(tx: Tx, removalEpisodeId: string, month?: string): Promise<'title-iv-e' | 'state'> {
    const [row] = await tx.db
      .select({
        status: iveDetermination.status,
        outcome: iveDetermination.outcome,
        claimMonths: iveDetermination.claimMonths,
      })
      .from(iveDetermination)
      .where(
        and(
          eq(iveDetermination.removalEpisodeId, removalEpisodeId),
          eq(iveDetermination.type, 'foster-care'),
          eq(iveDetermination.periodNo, 0),
        ),
      );
    // Increment 188 (IVE-FC-33): a month before the court finding is not claimed.
    return row?.status === 'approved' &&
      row.outcome === 'eligible-reimbursable' &&
      claimableIn(row.claimMonths as ClaimMonth[] | null, month)
      ? 'title-iv-e'
      : 'state';
  }

  assign(actor: ActorContext, id: string, specialistId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      await assertIveOversight(this.cases, tx, row, caps, IVE_ASSIGN); // Increment 139: data scope
      const definition = await this.defs.workflowAt(tx, IVE_WORKFLOW, row.workflowVersion);
      const next = planTransition(definition, row.status, 'assign', { userId: actor.userId, roles: caps });
      const updated = await this.save(tx, row, { status: next.to, specialistId, supervisorId: actor.userId });
      await this.timers.reassign(tx, id, specialistId);
      await tx.audit({
        action: 'eligibility.ive-assigned',
        entityType: IVE_RECORD,
        entityId: id,
        after: { specialistId },
      });
      return updated;
    });
  }

  /** The worksheet of the initial (`ive.worksheet`) or of a review period (`ive.redetermination`). */
  saveWorksheet(
    actor: ActorContext,
    id: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.working(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expected, 'determination'); // Increment 132 (F4 phase 1)
      const form = await this.defs.form(tx, row.periodNo > 0 ? IVE_REDETERMINATION_FORM : IVE_WORKSHEET_FORM);
      const inh = await this.inherited.gather(tx, row);
      const options = await formOptions(form.definition, (t) => this.codes.keys(tx, t), inh.household);
      const problems = validateResponse(form.definition, answers, (t) => options.get(t) ?? []);
      if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
      const responseId = await this.responses.save(tx, {
        formKey: form.definition.key,
        formVersion: form.version,
        subjectType: IVE_RECORD,
        subjectId: id,
        answers,
      });
      // A changed worksheet invalidates the earlier determination.
      const updated = await this.save(tx, row, {
        worksheetResponseId: responseId,
        outcome: null,
        components: null,
        outcomeBasis: null,
        claimMonths: null,
        determinedAt: null,
      });
      await tx.audit({
        action: 'eligibility.ive-worksheet-saved',
        entityType: IVE_RECORD,
        entityId: id,
        after: { form: `${form.definition.key}@v${form.version}` },
      });
      return updated;
    });
  }

  /**
   * Increment 78: the voluntary placement agreement date (Q13-2) and the extended foster care
   * condition (Q15-2), recorded by the specialist; the earlier determination no longer stands.
   */
  saveFacts(
    actor: ActorContext,
    id: string,
    input: { vpaSignedOn?: string | null | undefined; extensionCondition?: string | null | undefined },
    caps: readonly string[],
    expected?: number,
  ) {
    return this.working(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expected, 'determination');
      if (input.extensionCondition)
        await assertCodes(tx, this.codes, [
          { field: 'extensionCondition', table: 'ive-extension-condition', value: input.extensionCondition },
        ]);
      const changes = {
        ...(input.vpaSignedOn !== undefined ? { vpaSignedOn: input.vpaSignedOn } : {}),
        ...(input.extensionCondition !== undefined ? { extensionCondition: input.extensionCondition } : {}),
      };
      const updated = await this.save(tx, row, {
        ...changes,
        outcome: null,
        components: null,
        outcomeBasis: null,
        claimMonths: null,
        determinedAt: null,
      });
      await tx.audit({
        action: 'eligibility.ive-facts-saved',
        entityType: IVE_RECORD,
        entityId: id,
        before: { vpaSignedOn: row.vpaSignedOn, extensionCondition: row.extensionCondition },
        after: changes,
      });
      return updated;
    });
  }

  /** Runs the determination from current facts; stores components, outcome, basis and rule versions. */
  determine(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.working(actor, id, caps, async (tx, row) => {
      const { components, outcome, ruleRefs, basis, deemedIncome, claimMonths } =
        await this.evaluator.evaluate(tx, row);
      const updated = await this.save(tx, row, {
        components,
        outcome,
        ruleRefs,
        outcomeBasis: basis,
        claimMonths: claimMonths ?? null,
        determinedAt: tx.now,
        // Increment 160: the deemed income as determined, with the current table versions.
        ...(deemedIncome ? { deemedIncome } : {}),
      });
      await tx.audit({
        action: 'eligibility.ive-determined',
        entityType: IVE_RECORD,
        entityId: id,
        after: {
          outcome,
          ruleRefs,
          basis,
          claimableFrom: claimMonths?.find((m) => m.claimable)?.month ?? null,
        },
      });
      return updated;
    });
  }

  /** The specialist sends with the narrative, signature and date (FD 11 img17, img43). */
  submit(actor: ActorContext, id: string, narrative: string, caps: readonly string[], signed: Signed = {}) {
    return this.working(actor, id, caps, async (tx, row) => {
      const definition = await this.defs.workflowAt(tx, IVE_WORKFLOW, row.workflowVersion);
      await assertNotIncomplete(this.defs, tx, row.outcome);
      await assertSigned(this.defs, tx, signed, 'IV-E Specialist');
      const checks = this.checks({ ...row, narrative });
      const next = planTransition(
        definition,
        row.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      const updated = await this.save(tx, row, {
        status: next.to,
        narrative: narrative.trim(),
        submittedBy: actor.userId,
        specialistSignature: signed.signature ?? null,
        specialistSignedOn: signed.signedOn ?? null,
        supervisorSignature: null,
        supervisorSignedOn: null,
      });
      const facts = await this.cases.removalFacts(tx, row.removalEpisodeId);
      await this.approvals.submit(tx, {
        subjectType: IVE_RECORD,
        subjectId: id,
        recordType: IVE_RECORD,
        recordId: id,
        kind: 'eligibility.ive-determination',
        title: `IV-E ${row.periodNo ? `redetermination ${row.periodNo}` : 'determination'} · ${facts.caseNumber}`,
        summary: String(row.outcome),
        dueAt: addHours(tx.now, 48),
      });
      await tx.audit({
        action: 'eligibility.ive-submitted',
        entityType: IVE_RECORD,
        entityId: id,
        after: { outcome: row.outcome, signedOn: signed.signedOn ?? null },
      });
      return updated;
    });
  }

  /**
   * The IV-E supervisor's review on the determination (FD 11 img20–img27): comments, signature and
   * date, then approve; or reject (returned to the specialist).
   */
  review(
    actor: ActorContext,
    id: string,
    input: Signed & { decision: 'approve' | 'reject'; comments?: string | undefined },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const pending = await this.approvals.pendingFor(tx, id);
      if (!pending || row.status !== 'submitted')
        throw new InvalidTransitionError('This determination is not waiting for the IV-E supervisor.');
      if (input.decision === 'approve') await assertSigned(this.defs, tx, input, 'IV-E Supervisor');
      const decision: ApprovalDecision = input.decision === 'approve' ? 'approve' : 'return';
      const signedRow = await this.save(tx, row, {
        supervisorSignature: input.decision === 'approve' ? (input.signature ?? null) : null,
        supervisorSignedOn: input.decision === 'approve' ? (input.signedOn ?? null) : null,
      });
      await this.approvals.resolve(tx, id, decision, input.comments, caps);
      await this.decide(
        tx,
        { subjectId: id, submittedBy: pending.submittedBy } as PendingApproval,
        decision,
        input.comments,
        { userId: actor.userId, roles: caps },
        signedRow,
      );
      return this.load(tx, id);
    });
  }

  checks(row: Pick<DeterminationRow, 'outcome' | 'narrative'>) {
    return determinationChecks(row);
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
    loaded?: DeterminationRow,
  ) {
    const row = loaded ?? (await this.load(tx, request.subjectId));
    await assertIveOversight(this.cases, tx, row, actor.roles, IVE_APPROVE); // Increment 139
    const definition = await this.defs.workflowAt(tx, IVE_WORKFLOW, row.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      await assertNotIncomplete(this.defs, tx, row.outcome);
      // Increment 170: the supervisor signs on the determination's page before approving.
      if (!row.supervisorSignature && (await signaturesRequired(this.defs, tx)))
        throw new ValidationError('Sign the determination on its page before approving it.', [
          { field: 'signature', code: 'REQUIRED', message: 'IV-E Supervisor signature is required' },
        ]);
      await this.timers.satisfy(tx, row.id, TIMER_KEY);
      await this.timers.satisfy(tx, row.id, REDETERMINATION_KEY);
    }
    await this.save(tx, row, { status: next.to, decidedBy: actor.userId, decisionNote: note ?? null });
    // Increment 170: every review period up to the current one is listed (FD 11 img38).
    if (action === 'approve') await this.periods.sync(tx, row.removalEpisodeId, row.type);
    await tx.audit({
      action: `eligibility.ive-${action === 'approve' ? 'approved' : 'returned'}`,
      entityType: IVE_RECORD,
      entityId: row.id,
      after: { outcome: row.outcome, note, signedOn: row.supervisorSignedOn },
    });
  }

  /** Work on a determination is done by its assigned specialist (also the household, increment 160). */
  working<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: DeterminationRow) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (!caps.includes('eligibility.ive.use') || row.specialistId !== actor.userId)
        throw new ForbiddenError('Only the assigned IV-E specialist works on this determination.');
      if (!['in-progress', 'returned'].includes(row.status))
        throw new InvalidTransitionError('This determination is not open for changes.');
      return fn(tx, row);
    });
  }

  async load(tx: Tx, id: string): Promise<DeterminationRow> {
    const [row] = await tx.db.select().from(iveDetermination).where(eq(iveDetermination.id, id));
    if (!row) throw new NotFoundError('Determination not found');
    return row;
  }

  async save(tx: Tx, current: DeterminationRow, changes: Partial<DeterminationRow>) {
    const [row] = await tx.db
      .update(iveDetermination)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(iveDetermination.id, current.id), eq(iveDetermination.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this determination. Reload it.');
    return row;
  }
}
