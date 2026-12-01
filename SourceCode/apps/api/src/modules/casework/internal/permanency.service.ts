import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { permanencyPlan, permanencyReview } from '@ccwis/db';
import { missingRequired } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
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
  type CaseworkCheck,
  PERMANENCY_GOAL_TABLE,
  PERMANENCY_RECORD,
  PERMANENCY_WORKFLOW,
  SERVICE_CASE_RECORD,
} from '../casework.api.js';
import { assertFamilyWorker, caseworkHours, loadCase, members } from './casework.store.js';
import { activeRemovals } from './removal.store.js';

type PlanRow = typeof permanencyPlan.$inferSelect;

import { currentPlacement } from './adoption-checks.js';
import { assertNotAdoptedBirthRecord } from './adopted-plan-guard.js';
import { goalsRecorded } from './permanency-goal-checks.js';
import { restartReviewTimer, reviewKey } from './permanency-review-due.js';
import { cjamsColumns } from './permanency-questions.js';
import { permanencyPlanSummary } from './approval-summaries.js';

export interface PlanInput {
  readonly childPersonId: string;
  readonly primaryGoal: string;
  readonly concurrentGoal?: string | undefined;
  readonly goalSetOn: string;
  readonly targetOn?: string | undefined;
  readonly justification?: string | undefined;
  /** 42 U.S.C. 675(5)(E): why no TPR petition is filed (Q26-2). */
  readonly tprException?: string | undefined;
  readonly tprExceptionReason?: string | undefined;
  readonly concurrentSetOn?: string | undefined;
  readonly primaryComments?: string | undefined;
  readonly concurrentComments?: string | undefined;
  readonly achievedOn?: string | undefined;
  /** Increment 235 (B10): Parent 1 Name* (needed to submit) and Parent 2 Name, persons of the case. */
  readonly parent1PersonId?: string | undefined;
  readonly parent2PersonId?: string | undefined;
}

const IN_PROGRESS = ['draft', 'submitted', 'returned'];

/**
 * Permanency plans (model2.json `permanency-plan`, FD 07 §1, FD 15; increment 12): versioned per
 * child; the order of preference, APPLA age and justification are a decision table (PR5).
 */
@Injectable()
export class PermanencyService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.permanency-plan'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      // Demo validation of video 15 (OOH-36): "Permanency plan review" opens the case's Permanency tab.
      link: (recordId) => `/app/casework/cases/${recordId}?tab=permanency`,
    });
  }

  /** A new version for a child; only one version may be in progress at a time. */
  draft(actor: ActorContext, caseId: string, input: PlanInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      const people = await members(tx, caseId);
      if (!people.some((p) => p.personId === input.childPersonId && p.roles.includes('child')))
        throw new ValidationError('Choose a child who is a member of this case.', [
          { field: 'childPersonId', code: 'NOT_A_CHILD', message: 'Not a child of this case' },
        ]);
      // Increment 283 (ADP4-32, Q3): no new plan on the birth record of an adopted child.
      await assertNotAdoptedBirthRecord(tx, input.childPersonId);
      await this.validate(tx, input, people);
      // Increment 265 (GAP1-31, GAP4-5, ADP1-3): a plan is for a child placed with a provider.
      if (!(await currentPlacement(tx, caseId, input.childPersonId)))
        throw new ValidationError(NO_PLACEMENT, [
          { field: 'childPersonId', code: 'NO_PLACEMENT', message: NO_PLACEMENT },
        ]);
      const versions = await this.versions(tx, caseId, input.childPersonId);
      if (versions.some((v) => IN_PROGRESS.includes(v.status)))
        throw new InvalidTransitionError('Finish the plan version in progress for this child first.');
      const { definition, version } = await this.defs.currentWorkflow(tx, PERMANENCY_WORKFLOW);
      const [created] = await tx.db
        .insert(permanencyPlan)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId,
          versionNo: (versions[0]?.versionNo ?? 0) + 1,
          status: definition.initial,
          workflowVersion: version,
          ...this.columns(input),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      await this.audit(tx, caseId, 'casework.permanency-drafted', {
        planId: created.id,
        primaryGoal: input.primaryGoal,
      });
      return created;
    });
  }

  update(actor: ActorContext, planId: string, input: PlanInput, caps: readonly string[], expected?: number) {
    return this.work(actor, planId, caps, ['draft', 'returned'], async (tx, plan) => {
      assertVersion(plan.version, expected, 'permanency plan');
      if (input.childPersonId !== plan.childPersonId)
        throw new ValidationError('A plan belongs to one child.');
      await this.validate(tx, input, await members(tx, plan.caseId));
      return this.save(tx, plan, this.columns(input));
    });
  }

  /**
   * Live prerequisites, enforced as workflow guards. Increment 235: only the checks the plan's bound
   * workflow version guards (v2 adds Parent 1 and the ten questions).
   */
  async checks(tx: Tx, plan: PlanRow): Promise<CaseworkCheck[]> {
    const definition = await this.defs.workflowAt(tx, PERMANENCY_WORKFLOW, plan.workflowVersion);
    const guards = definition.transitions.find((t) => t.action === 'submit')?.guards ?? [];
    return (await this.allChecks(tx, plan)).filter((c) => guards.includes(c.key));
  }

  private async allChecks(tx: Tx, plan: PlanRow): Promise<CaseworkCheck[]> {
    const primary = await this.goalRule(tx, plan.primaryGoal);
    // OOH-34 (demo validation): the age limit (APPLA from 14) applies to the concurrent goal too.
    const concurrent = plan.concurrentGoal ? await this.goalRule(tx, plan.concurrentGoal) : null;
    const [child] = await this.persons.summaries(tx, [plan.childPersonId]);
    const age = child?.birthDate ? ageOn(child.birthDate, await this.calendar.today(tx)) : null;
    const goals = goalsRecorded(plan, { primary, concurrent }, age);
    const tooYoung = goals.tooYoung;
    const goalsOk = goals.met;
    const needs = primary.needsJustification;
    const justified = !needs || (plan.justification ?? '').trim().length >= 10;
    const inCare = (await activeRemovals(tx, plan.caseId)).some(
      (r) => r.childPersonId === plan.childPersonId && r.status !== 'submitted',
    );
    const missing = await this.missingAnswers(tx, plan);
    return [
      {
        key: 'goals-recorded',
        label: 'A primary and a different concurrent goal the child is old enough for',
        met: goalsOk,
        detail: tooYoung
          ? tooYoung.goal === 'primary'
            ? `This goal needs the child to be at least ${tooYoung.minAge}`
            : `The concurrent goal needs the child to be at least ${tooYoung.minAge}`
          : goalsOk
            ? 'Recorded'
            : 'Add a concurrent goal different from the primary goal',
      },
      {
        key: 'justification-when-needed',
        label: 'Why goals higher in the order of preference were ruled out',
        met: justified,
        detail: needs
          ? justified
            ? 'Recorded'
            : 'Needed for this primary goal'
          : 'Not needed for reunification',
      },
      {
        key: 'child-in-care',
        label: 'The child is in out-of-home care',
        met: inCare,
        detail: inCare ? 'In care' : 'A permanency plan is for a child with an approved removal',
      },
      {
        key: 'parent-recorded',
        label: 'Parent 1 is recorded',
        met: Boolean(plan.parent1PersonId),
        detail: plan.parent1PersonId ? 'Recorded' : 'Choose Parent 1',
      },
      {
        key: 'questions-answered',
        label: 'Every plan question has an answer and an explanation',
        met: missing === 0,
        detail: missing === 0 ? 'Answered' : `${missing} answers or explanations still missing`,
      },
    ];
  }

  /** Required answers of the plan questions still missing (the saved draft, at its form version). */
  private async missingAnswers(tx: Tx, plan: PlanRow): Promise<number> {
    if (!plan.questionsResponseId) {
      const { definition } = await this.defs.form(tx, QUESTIONS_FORM);
      return missingRequired(definition, {}).length;
    }
    const saved = await this.responses.get(tx, plan.questionsResponseId);
    const definition = await this.defs.formAt(tx, saved.formKey, saved.formVersion);
    return missingRequired(definition, saved.answers).length;
  }

  submit(actor: ActorContext, planId: string, caps: readonly string[]) {
    return this.work(actor, planId, caps, ['draft', 'returned'], async (tx, plan, caseNumber) => {
      const definition = await this.defs.workflowAt(tx, PERMANENCY_WORKFLOW, plan.workflowVersion);
      const checks = await this.checks(tx, plan);
      const next = planTransition(
        definition,
        plan.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      const updated = await this.save(tx, plan, { status: next.to, submittedBy: actor.userId });
      const due = await caseworkHours(tx, this.defs, 'permanency-plan-approval');
      await this.approvals.submit(tx, {
        subjectType: PERMANENCY_RECORD,
        subjectId: plan.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: plan.caseId,
        kind: 'casework.permanency-plan',
        title: `Permanency plan v${plan.versionNo} · ${caseNumber}`,
        summary: await permanencyPlanSummary((t, k) => this.codes.labelOf(tx, t, k), plan),
        dueAt: addHours(tx.now, due.hours),
      });
      await this.audit(tx, plan.caseId, 'casework.permanency-submitted', { planId });
      return updated;
    });
  }

  end(
    actor: ActorContext,
    planId: string,
    input: { endedOn: string; endReason: string; achievedOn?: string | undefined },
    caps: readonly string[],
  ) {
    return this.work(actor, planId, caps, ['approved'], async (tx, plan) => {
      await assertCodes(tx, this.codes, [
        { field: 'endReason', table: 'permanency-end-reason', value: input.endReason },
      ]);
      // Increment 235 (B10): End Date, End Reason and Achieved Date are in the plan form.
      if (input.endedOn < plan.goalSetOn)
        throw new ValidationError('The end date cannot be before the plan established date.', [
          { field: 'endedOn', code: 'BEFORE_START', message: 'Before the plan established date' },
        ]);
      const waiting = await tx.db
        .select({ id: permanencyReview.id })
        .from(permanencyReview)
        .where(and(eq(permanencyReview.planId, planId), eq(permanencyReview.status, 'submitted')));
      if (waiting.length)
        throw new InvalidTransitionError("Wait for the supervisor's decision on the plan review first.");
      const definition = await this.defs.workflowAt(tx, PERMANENCY_WORKFLOW, plan.workflowVersion);
      const next = planTransition(definition, plan.status, 'end', { userId: actor.userId, roles: caps });
      const updated = await this.save(tx, plan, {
        status: next.to,
        endedOn: input.endedOn,
        endReason: input.endReason,
        ...(input.achievedOn ? { achievedOn: input.achievedOn } : {}),
      });
      await this.timers.satisfy(tx, plan.caseId, reviewKey(plan.childPersonId));
      await this.audit(tx, plan.caseId, 'casework.permanency-ended', { planId, endReason: input.endReason });
      return updated;
    });
  }

  /** Plans of a case, newest version first per child. */
  plans(tx: Tx, caseId: string) {
    return tx.db
      .select()
      .from(permanencyPlan)
      .where(eq(permanencyPlan.caseId, caseId))
      .orderBy(desc(permanencyPlan.versionNo));
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const plan = await this.load(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, PERMANENCY_WORKFLOW, plan.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, plan.status, action, actor);
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      const current = (await this.versions(tx, plan.caseId, plan.childPersonId)).filter(
        (v) => v.status === 'approved' && v.id !== plan.id,
      );
      for (const v of current) await this.save(tx, v, { status: 'superseded' });
      const caseNumber = (await loadCase(tx, plan.caseId)).caseNumber;
      await this.restartReviewTimer(tx, plan, caseNumber, tx.now);
    }
    await this.save(tx, plan, { status: next.to, decidedBy: actor.userId, decisionNote: note ?? null });
    await this.audit(
      tx,
      plan.caseId,
      `casework.permanency-${action === 'approve' ? 'approved' : 'returned'}`,
      {
        planId: plan.id,
        note,
      },
    );
  }

  /** The next periodic review is due (increments 235 and 265; see permanency-review-due.ts). */
  restartReviewTimer(tx: Tx, plan: PlanRow, caseNumber: string, from: Date): Promise<void> {
    const deps = { defs: this.defs, timers: this.timers, persons: this.persons, calendar: this.calendar };
    return restartReviewTimer(tx, deps, plan, caseNumber, from);
  }

  private async goalRule(tx: Tx, goal: string) {
    const out = (await this.defs.decide(tx, PERMANENCY_GOAL_TABLE, { goal })).outputs[0] ?? {};
    return {
      rank: Number(out['rank'] ?? 9),
      minAge: Number(out['minAge'] ?? 0),
      needsJustification: out['needsJustification'] !== false,
    };
  }

  private async validate(tx: Tx, input: PlanInput, people: readonly { personId: string }[]): Promise<void> {
    // Increment 235 (B10): the parents are persons of the case, other than the child, and differ.
    for (const field of ['parent1PersonId', 'parent2PersonId'] as const) {
      const id = input[field];
      if (id && (id === input.childPersonId || !people.some((p) => p.personId === id)))
        throw new ValidationError('Choose a parent who is a member of this case.', [
          { field, code: 'NOT_A_MEMBER', message: 'Not a person of this case' },
        ]);
    }
    if (input.parent1PersonId && input.parent1PersonId === input.parent2PersonId)
      throw new ValidationError('Parent 1 and Parent 2 are different people.', [
        { field: 'parent2PersonId', code: 'SAME_PERSON', message: 'Same as Parent 1' },
      ]);
    await assertCodes(tx, this.codes, [
      { field: 'primaryGoal', table: 'permanency-goal', value: input.primaryGoal },
      { field: 'concurrentGoal', table: 'permanency-goal', value: input.concurrentGoal ?? null },
      { field: 'tprException', table: 'tpr-exception', value: input.tprException ?? null },
    ]);
    if (input.tprException && (input.tprExceptionReason ?? '').trim().length < 10)
      throw new ValidationError('Describe why no petition is filed.', [
        { field: 'tprExceptionReason', code: 'REQUIRED', message: 'At least 10 characters' },
      ]);
    if (input.targetOn && input.targetOn < input.goalSetOn)
      throw new ValidationError('The target date cannot be before the date the goal was set.', [
        { field: 'targetOn', code: 'BEFORE_START', message: 'Before the goal date' },
      ]);
  }

  private columns(input: PlanInput) {
    return {
      primaryGoal: input.primaryGoal,
      concurrentGoal: input.concurrentGoal ?? null,
      goalSetOn: input.goalSetOn,
      targetOn: input.targetOn ?? null,
      justification: input.justification?.trim() || null,
      tprException: input.tprException ?? null,
      tprExceptionReason: input.tprException ? (input.tprExceptionReason?.trim() ?? null) : null,
      ...cjamsColumns(input),
      parent1PersonId: input.parent1PersonId ?? null,
      parent2PersonId: input.parent2PersonId ?? null,
    };
  }

  private versions(tx: Tx, caseId: string, childPersonId: string) {
    return tx.db
      .select()
      .from(permanencyPlan)
      .where(and(eq(permanencyPlan.caseId, caseId), eq(permanencyPlan.childPersonId, childPersonId)))
      .orderBy(desc(permanencyPlan.versionNo));
  }

  async load(tx: Tx, id: string): Promise<PlanRow> {
    const [row] = await tx.db.select().from(permanencyPlan).where(eq(permanencyPlan.id, id));
    if (!row) throw new NotFoundError('Permanency plan not found');
    return row;
  }

  async save(tx: Tx, current: PlanRow, changes: Partial<PlanRow>): Promise<PlanRow> {
    const [row] = await tx.db
      .update(permanencyPlan)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(permanencyPlan.id, current.id), eq(permanencyPlan.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this plan. Reload it and try again.');
    return row;
  }

  private work<T>(
    actor: ActorContext,
    planId: string,
    caps: readonly string[],
    statuses: readonly string[],
    fn: (tx: Tx, plan: PlanRow, caseNumber: string) => Promise<T>,
  ): Promise<T> {
    return this.uow.run(actor, async (tx) => {
      const plan = await this.load(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (!statuses.includes(plan.status))
        throw new InvalidTransitionError('This plan cannot be changed in its current state.');
      return fn(tx, plan, row.caseNumber);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}

export { reviewKey };
/** Increment 265 (GAP1-31, ADP1-3): no plan before the child is placed. */
const NO_PLACEMENT = 'Add a placement before a permanency plan.';
const QUESTIONS_FORM = 'casework.permanency-questions';
