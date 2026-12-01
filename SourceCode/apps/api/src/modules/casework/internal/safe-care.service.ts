import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { safeCarePlan } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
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
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, caseConfig, loadCase, members } from './casework.store.js';
import { validatedForm } from './validated-form.js';
import { assertCanStartPlan, planContext, withPlanValues } from './safe-care-rules.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  PERSON_DIRECTORY,
  PERSON_ELIGIBILITY,
  type PersonDirectory,
  type PersonEligibilityReader,
} from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';

type PlanRow = typeof safeCarePlan.$inferSelect;
const WORKFLOW = 'casework.safe-care-plan';
const FORMS = { pads: 'casework.pads', plan: 'casework.plan-of-safe-care' } as const;

/**
 * Plan of Safe Care for a substance-exposed newborn (CAPTA; reference SEN case; MN FR10;
 * increment 17): PADS screening and the plan as forms, supervisor approval, one approved plan per
 * child at a time (FR10.63).
 */
@Injectable()
export class SafeCareService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(PERSON_ELIGIBILITY) private readonly addresses: PersonEligibilityReader,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.safe-care-plan'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  start(actor: ActorContext, caseId: string, childPersonId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      // Increment 151: offered where the case type shows the tab (CJAMS POSC on the in-home case);
      // required to close only where safeCarePlan says so (SEN).
      const config = await caseConfig(tx, this.defs, row.caseType);
      if (!config.safeCarePlan && !config.tabs.includes('safe-care'))
        throw new InvalidTransitionError('This case type has no Plan of Safe Care.');
      if (!(await members(tx, caseId)).some((m) => m.personId === childPersonId && m.roles.includes('child')))
        throw new ValidationError('Choose a child who is a member of this case.', [
          { field: 'childPersonId', code: 'NOT_A_CHILD', message: 'Not a child of this case' },
        ]);
      // Increment 174 (CJAMS SEN document): a SEN child on the case and a completed PADS assessment.
      await assertCanStartPlan(tx, { defs: this.defs, persons: this.persons }, caseId, childPersonId);
      const versions = await this.versions(tx, caseId, childPersonId);
      if (versions.some((v) => ['draft', 'submitted', 'returned'].includes(v.status)))
        throw new InvalidTransitionError('Finish the plan in progress for this child first.');
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [created] = await tx.db
        .insert(safeCarePlan)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId,
          versionNo: (versions[0]?.versionNo ?? 0) + 1,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.audit(tx, caseId, 'casework.safe-care-plan-started', { planId: created?.id });
      return created;
    });
  }

  /** Saves the PADS screening or the plan form, validated by the engine the browser runs. */
  saveForm(
    actor: ActorContext,
    planId: string,
    which: 'pads' | 'plan',
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, planId, caps, async (tx, plan) => {
      assertVersion(plan.version, expected, 'plan of safe care');
      // Increment 174: the plan's read-only Section I values are the server's; its people are the case's.
      const context = await this.context(tx, await loadCase(tx, plan.caseId));
      if (which === 'plan') answers = withPlanValues(answers, context.values);
      const { definition, version } = await validatedForm(tx, this.defs, this.codes, FORMS[which], answers, {
        'case.persons': context.caseMembers,
      });
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: 'casework.safe-care-plan',
        subjectId: planId,
        answers,
      });
      const updated = await this.save(
        tx,
        plan,
        which === 'pads' ? { padsResponseId: responseId } : { planResponseId: responseId },
      );
      await this.audit(tx, plan.caseId, `casework.safe-care-${which}-saved`, {
        planId,
        form: `${definition.key}@v${version}`,
      });
      return updated;
    });
  }

  /** The checks the plan's workflow version names (v1 also needed the PADS inside the plan). */
  async checksFor(tx: Tx, plan: PlanRow) {
    const guards = new Set(
      (await this.defs.workflowAt(tx, WORKFLOW, plan.workflowVersion)).transitions.find(
        (t) => t.action === 'submit',
      )?.guards,
    );
    return this.checks(plan).filter((c) => guards.has(c.key));
  }

  checks(plan: PlanRow) {
    return [
      {
        key: 'pads-recorded',
        label: 'Caregiver substance use screening recorded',
        met: Boolean(plan.padsResponseId),
        detail: plan.padsResponseId ? 'Recorded' : 'Missing',
      },
      {
        key: 'plan-recorded',
        label: 'Plan of Safe Care completed',
        met: Boolean(plan.planResponseId),
        detail: plan.planResponseId ? 'Recorded' : 'Missing',
      },
    ];
  }

  submit(actor: ActorContext, planId: string, caps: readonly string[], supervisorId?: string) {
    return this.work(actor, planId, caps, async (tx, plan, caseNumber) => {
      const definition = await this.defs.workflowAt(tx, WORKFLOW, plan.workflowVersion);
      const checks = await this.checksFor(tx, plan);
      const next = planTransition(
        definition,
        plan.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      const updated = await this.save(tx, plan, { status: next.to, submittedBy: actor.userId });
      await this.approvals.submit(tx, {
        subjectType: 'casework.safe-care-plan',
        subjectId: planId,
        recordType: SERVICE_CASE_RECORD,
        recordId: plan.caseId,
        kind: 'casework.safe-care-plan',
        title: `Plan of Safe Care v${plan.versionNo} · ${caseNumber}`,
        summary: 'Substance-exposed newborn',
        dueAt: addHours(tx.now, 48),
        // Increment 174 (CJAMS suite r68): the supervisor chosen in the Send for Approval list.
        assignedTo: supervisorId ?? null,
      });
      await this.audit(tx, plan.caseId, 'casework.safe-care-plan-submitted', { planId });
      return updated;
    });
  }

  /** Increment 174: the plan's prefilled Section I (today, the worker, the unit, each SEN newborn). */
  async context(tx: Tx, row: Parameters<typeof planContext>[2]) {
    const deps = { persons: this.persons, users: this.users, addresses: this.addresses };
    return planContext(tx, deps, row, await this.calendar.today(tx));
  }

  /** Plans of a case with their form answers, newest version first. */
  async list(tx: Tx, caseId: string) {
    const rows = await tx.db
      .select()
      .from(safeCarePlan)
      .where(eq(safeCarePlan.caseId, caseId))
      .orderBy(desc(safeCarePlan.versionNo));
    const out = [];
    for (const r of rows)
      out.push({
        id: r.id,
        childPersonId: r.childPersonId,
        versionNo: r.versionNo,
        version: r.version,
        status: r.status,
        decisionNote: r.decisionNote,
        pads: r.padsResponseId ? (await this.responses.get(tx, r.padsResponseId)).answers : null,
        plan: r.planResponseId ? (await this.responses.get(tx, r.planResponseId)).answers : null,
        checks: await this.checksFor(tx, r),
      });
    return out;
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const plan = await this.load(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, WORKFLOW, plan.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, plan.status, action, actor);
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      for (const v of await this.versions(tx, plan.caseId, plan.childPersonId))
        if (v.status === 'approved' && v.id !== plan.id) await this.save(tx, v, { status: 'superseded' });
    }
    await this.save(tx, plan, { status: next.to, decidedBy: actor.userId, decisionNote: note ?? null });
    if (action === 'approve') await this.startReviewTimer(tx, plan);
    await this.audit(
      tx,
      plan.caseId,
      `casework.safe-care-plan-${action === 'approve' ? 'approved' : 'returned'}`,
      { planId: plan.id, note },
    );
  }

  /** The approved plan's review date (form answer `reviewOn`) becomes a timer on the case (Q17-3). */
  private async startReviewTimer(tx: Tx, plan: PlanRow): Promise<void> {
    const key = `safe-care-review:${plan.childPersonId}`;
    await this.timers.satisfy(tx, plan.caseId, key);
    const answers = plan.planResponseId ? (await this.responses.get(tx, plan.planResponseId)).answers : {};
    const reviewOn = answers['reviewOn'];
    if (typeof reviewOn !== 'string' || !reviewOn) return;
    const c = await loadCase(tx, plan.caseId);
    await this.timers.start(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: plan.caseId,
      key,
      label: `Plan of Safe Care review · ${c.caseNumber}`,
      dueAt: new Date(`${reviewOn}T12:00:00Z`),
      ...(c.familyWorkerId ? { ownerUserId: c.familyWorkerId } : {}),
    });
  }

  private versions(tx: Tx, caseId: string, childPersonId: string) {
    return tx.db
      .select()
      .from(safeCarePlan)
      .where(and(eq(safeCarePlan.caseId, caseId), eq(safeCarePlan.childPersonId, childPersonId)))
      .orderBy(desc(safeCarePlan.versionNo));
  }

  private async load(tx: Tx, id: string): Promise<PlanRow> {
    const [row] = await tx.db.select().from(safeCarePlan).where(eq(safeCarePlan.id, id));
    if (!row) throw new NotFoundError('Plan of Safe Care not found');
    return row;
  }

  private async save(tx: Tx, current: PlanRow, changes: Partial<PlanRow>) {
    const [row] = await tx.db
      .update(safeCarePlan)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(safeCarePlan.id, current.id), eq(safeCarePlan.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this plan. Reload it.');
    return row;
  }

  private work<T>(
    actor: ActorContext,
    planId: string,
    caps: readonly string[],
    fn: (tx: Tx, plan: PlanRow, caseNumber: string) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const plan = await this.load(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (!['draft', 'returned'].includes(plan.status))
        throw new InvalidTransitionError('This plan is not open for changes.');
      return fn(tx, plan, row.caseNumber);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
