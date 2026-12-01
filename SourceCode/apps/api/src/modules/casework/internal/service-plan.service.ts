import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { planItem, servicePlan, uuidv7 } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertVersion } from '../../../common/zod-body.js';
import { CODE_TABLE_READER, type CodeTableReader, assertCodes } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { checkSupervisor } from './case-closure-extras.js';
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
} from '../../workflow/workflow.api.js';
import {
  CASEWORK_EVENTS,
  type CaseworkCheck,
  SERVICE_CASE_RECORD,
  SERVICE_PLAN_RECORD,
} from '../casework.api.js';
import {
  assertFamilyWorker,
  caseConfig,
  caseworkHours,
  items,
  loadCase,
  loadPlan,
  nextVersionNo,
  plans,
  savePlan,
  type ServicePlanRow,
} from './casework.store.js';
import { CasePlanDue } from './case-plan-due.js';
import { validatedForm } from './validated-form.js';
import { assertPlanItem, childrenCandidacyCheck, copyPlan } from './service-plan-rules.js';
import { assertVersionFields, PLAN_NAME_REQUIRED, type VersionInput } from './service-plan-version.js';
import { seriesKey, versionsOfSeries } from './service-plans-facts.js';

export interface PlanItemInput {
  readonly kind: 'goal' | 'objective' | 'action';
  readonly parentId?: string | undefined;
  readonly text: string;
  readonly responsible?: string | undefined;
  readonly beneficiaryPersonIds?: string[] | undefined;
  /** Increment 92 (CJAMS). */
  readonly code?: string | undefined;
  readonly status?: string | undefined;
  readonly relatedNeeds?: string[] | undefined;
  readonly relatedStrengths?: string[] | undefined;
  readonly responsiblePersonId?: string | undefined;
  readonly startOn?: string | undefined;
  readonly endOn?: string | undefined;
  readonly comments?: string | undefined;
}

/** A goal holds objectives and an objective holds actions (FD 03 service plan). */
const PARENT_KIND: Record<PlanItemInput['kind'], 'goal' | 'objective' | null> = {
  goal: null,
  objective: 'goal',
  action: 'objective',
};

/**
 * The service plan (model2.json `rfs` stage 4): one plan per open case, kept as versions. Each
 * version needs its own candidacy determination and supervisor approval; a new version starts from
 * the last approved one (FD 03).
 */
@Injectable()
export class ServicePlanService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly casePlanDue: CasePlanDue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.service-plan'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  /**
   * Starts the next version, copying the goals, objectives and actions of the last approved one.
   * Increment 151 (CJAMS Add Service Plan and Version generation filters): the plan name (kept from
   * the last version when not given), the version's start and end dates and its persons benefiting.
   */
  startVersion(actor: ActorContext, caseId: string, input: VersionInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      const all = await plans(tx, caseId);
      // Increment 236 (B12 plans grid, Q-A12): the version joins the chosen plan, a new plan, or
      // (neither given) the case's latest plan. "In progress" is per plan.
      if (input.newPlan && input.seriesId)
        throw new ValidationError('Add a new plan or a version of a plan, not both.');
      if (input.newPlan && !input.name?.trim())
        throw new ValidationError(PLAN_NAME_REQUIRED, [
          { field: 'name', code: 'REQUIRED', message: PLAN_NAME_REQUIRED },
        ]);
      const series = input.newPlan ? null : (input.seriesId ?? (all[0] ? seriesKey(all[0]) : null));
      if (input.seriesId && !all.some((p) => seriesKey(p) === input.seriesId))
        throw new NotFoundError('Service plan not found');
      const versions = series ? versionsOfSeries(all, series) : [];
      if (versions.some((p) => p.status !== 'approved'))
        throw new InvalidTransitionError('Finish the version in progress before starting another.');
      const name = input.name?.trim() || versions[0]?.name || '';
      await assertVersionFields(tx, caseId, {
        name,
        startOn: input.startOn,
        endOn: input.endOn,
        beneficiaryPersonIds: input.beneficiaryPersonIds,
      });
      const id = uuidv7();
      const config = await caseConfig(tx, this.defs, row.caseType);
      const { version } = await this.defs.currentWorkflow(tx, config.planWorkflow);
      const [created] = await tx.db
        .insert(servicePlan)
        .values({
          id,
          agencyId: actor.agencyId,
          caseId,
          versionNo: await nextVersionNo(tx, caseId),
          name,
          startOn: input.startOn,
          endOn: input.endOn,
          beneficiaryPersonIds: input.beneficiaryPersonIds,
          // Increment 236: a new plan's series is its first version.
          seriesId: series ?? id,
          restricted: input.restricted ?? false,
          status: 'draft',
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      const previous = versions.find((p) => p.status === 'approved');
      // Increment 123: the per-child candidacy is carried too; the worker reviews it on the new version.
      if (previous) await copyPlan(tx, previous.id, created.id);
      await tx.audit({
        action: 'casework.plan-version-started',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: {
          planId: created.id,
          versionNo: created.versionNo,
          from: previous?.versionNo ?? null,
          seriesId: created.seriesId,
          restricted: created.restricted,
        },
      });
      return created;
    });
  }

  addItem(actor: ActorContext, planId: string, input: PlanItemInput, caps: readonly string[]) {
    return this.editable(actor, planId, caps, async (tx, plan) => {
      const expected = PARENT_KIND[input.kind];
      const current = await items(tx, plan.id);
      if (expected === null && input.parentId) throw new ValidationError('A goal has no parent.');
      await assertCodes(tx, this.codes, [
        { field: 'code', table: 'service-plan-goal', value: input.code },
        { field: 'status', table: 'plan-item-status', value: input.status },
        { field: 'relatedNeeds', table: 'need', value: input.relatedNeeds },
        { field: 'relatedStrengths', table: 'strength', value: input.relatedStrengths },
      ]);
      if (expected !== null) {
        const parent = current.find((i) => i.id === input.parentId);
        if (parent?.kind !== expected)
          throw new ValidationError(`Add the ${input.kind} under a ${expected}.`);
      }
      await assertPlanItem(tx, this.defs, plan, input);
      const [created] = await tx.db
        .insert(planItem)
        .values({
          agencyId: actor.agencyId,
          planId: plan.id,
          parentId: input.parentId ?? null,
          kind: input.kind,
          text: input.text.trim(),
          responsible: input.responsible?.trim() || null,
          beneficiaryPersonIds: input.beneficiaryPersonIds ?? [],
          sortOrder: current.length,
          code: input.code ?? null,
          status: input.status ?? 'in-progress',
          relatedNeeds: input.relatedNeeds ?? [],
          relatedStrengths: input.relatedStrengths ?? [],
          responsiblePersonId: input.responsiblePersonId ?? null,
          startOn: input.startOn ?? null,
          endOn: input.endOn ?? null,
          comments: input.comments ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'casework.plan-item-added',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, kind: input.kind },
      });
      return created;
    });
  }

  /** Removes an item and everything under it (soft delete). */
  removeItem(actor: ActorContext, planId: string, itemId: string, caps: readonly string[]) {
    return this.editable(actor, planId, caps, async (tx, plan) => {
      const current = await items(tx, plan.id);
      if (!current.some((i) => i.id === itemId)) throw new NotFoundError('Plan item not found');
      const doomed = new Set([itemId]);
      for (let grew = true; grew;) {
        grew = false;
        for (const i of current)
          if (i.parentId && doomed.has(i.parentId) && !doomed.has(i.id)) {
            doomed.add(i.id);
            grew = true;
          }
      }
      for (const id of doomed)
        await tx.db
          .update(planItem)
          .set({ deletedAt: tx.now, updatedBy: actor.userId, updatedAt: tx.now })
          .where(and(eq(planItem.id, id), eq(planItem.planId, plan.id)));
      await tx.audit({
        action: 'casework.plan-item-removed',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, removed: doomed.size },
      });
    });
  }

  saveCandidacy(
    actor: ActorContext,
    planId: string,
    answers: FormResponse,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.editable(actor, planId, caps, async (tx, plan, _caseNumber, caseType) => {
      assertVersion(plan.version, expectedVersion, 'plan'); // Increment 132 (F4 phase 1).
      const config = await caseConfig(tx, this.defs, caseType);
      const { definition, version } = await validatedForm(
        tx,
        this.defs,
        this.codes,
        config.candidacyForm,
        answers,
      );
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: SERVICE_PLAN_RECORD,
        subjectId: plan.id,
        answers,
      });
      await savePlan(tx, plan, { candidacyResponseId: responseId });
      await tx.audit({
        action: 'casework.candidacy-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, form: `${definition.key}@v${version}` },
      });
    });
  }

  /** Submit checks, evaluated live; the same answers are the plan workflow's guards. */
  async submitChecks(tx: Tx, plan: ServicePlanRow): Promise<CaseworkCheck[]> {
    const list = await items(tx, plan.id);
    const goals = list.filter((i) => i.kind === 'goal');
    const complete = goals.filter((g) =>
      list.some(
        (o) =>
          o.kind === 'objective' &&
          o.parentId === g.id &&
          list.some((a) => a.kind === 'action' && a.parentId === o.id),
      ),
    );
    // Increment 123: only the checks the version's workflow guards (v1 plans keep the candidacy form).
    const config = await caseConfig(tx, this.defs, (await loadCase(tx, plan.caseId)).caseType);
    const definition = await this.defs.workflowAt(tx, config.planWorkflow, plan.workflowVersion);
    const guards = new Set(
      definition.transitions.filter((t) => t.action === 'submit').flatMap((t) => t.guards ?? []),
    );
    const checks: CaseworkCheck[] = [
      {
        key: 'has-goal-objective-action',
        label: 'At least one goal with an objective and an action',
        met: complete.length > 0,
        detail: `${complete.length} of ${goals.length} goals complete`,
      },
      await childrenCandidacyCheck(tx, plan),
      {
        key: 'candidacy-recorded',
        label: 'Candidacy determination for this version',
        met: Boolean(plan.candidacyResponseId),
        detail: plan.candidacyResponseId ? 'Recorded' : 'Missing',
      },
    ];
    return checks.filter((c) => guards.has(c.key));
  }

  /** Increment 95: the worker may choose the supervisor (CJAMS); otherwise any who may approve. */
  submit(actor: ActorContext, planId: string, caps: readonly string[], supervisorId?: string) {
    return this.editable(actor, planId, caps, async (tx, plan, caseNumber, caseType) => {
      await checkSupervisor(tx, this.users, actor.userId, supervisorId);
      const config = await caseConfig(tx, this.defs, caseType);
      const definition = await this.defs.workflowAt(tx, config.planWorkflow, plan.workflowVersion);
      const checks = await this.submitChecks(tx, plan);
      const next = planTransition(
        definition,
        plan.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => checks.find((c) => c.key === g)?.met ?? false,
      );
      await tx.db
        .update(servicePlan)
        .set({
          status: next.to,
          submittedBy: actor.userId,
          submittedAt: tx.now,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(servicePlan.id, plan.id));
      const due = await caseworkHours(tx, this.defs, 'service-plan-approval');
      await this.approvals.submit(tx, {
        subjectType: SERVICE_PLAN_RECORD,
        subjectId: plan.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: plan.caseId,
        kind: 'casework.service-plan',
        title: `Service plan v${plan.versionNo} · ${caseNumber}`,
        summary: `Service plan version ${plan.versionNo}`,
        dueAt: addHours(tx.now, due.hours),
        assignedTo: supervisorId ?? null,
      });
      await tx.audit({
        action: 'casework.plan-submitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, versionNo: plan.versionNo },
      });
      await tx.publish({
        name: CASEWORK_EVENTS.planSubmitted,
        aggregateId: plan.caseId,
        payload: { planId: plan.id },
      });
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const plan = await loadPlan(tx, request.subjectId);
    const config = await caseConfig(tx, this.defs, (await loadCase(tx, plan.caseId)).caseType);
    const definition = await this.defs.workflowAt(tx, config.planWorkflow, plan.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, plan.status, action, actor);
    // The submitter of a version cannot approve it (PR3; the reference enforced this in the browser only).
    if (decision === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    await tx.db
      .update(servicePlan)
      .set({
        status: next.to,
        decidedBy: actor.userId,
        decidedAt: tx.now,
        decisionNote: note ?? null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(servicePlan.id, plan.id));
    await tx.audit({
      action: decision === 'approve' ? 'casework.plan-approved' : 'casework.plan-returned',
      entityType: SERVICE_CASE_RECORD,
      entityId: plan.caseId,
      after: { planId: plan.id, versionNo: plan.versionNo, note },
    });
    if (decision === 'approve') await this.casePlanDue.satisfy(tx, plan.caseId);
    if (decision === 'approve')
      await tx.publish({
        name: CASEWORK_EVENTS.planApproved,
        aggregateId: plan.caseId,
        payload: { planId: plan.id },
      });
  }

  /** Plan edits need a draft or returned version on an open case worked by its family worker. */
  private editable<T>(
    actor: ActorContext,
    planId: string,
    caps: readonly string[],
    fn: (tx: Tx, plan: ServicePlanRow, caseNumber: string, caseType: string) => Promise<T>,
  ): Promise<T> {
    return this.uow.run(actor, async (tx) => {
      const plan = await loadPlan(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (plan.status !== 'draft' && plan.status !== 'returned')
        throw new InvalidTransitionError('This plan version is not open for changes.');
      return fn(tx, plan, row.caseNumber, row.caseType);
    });
  }
}
