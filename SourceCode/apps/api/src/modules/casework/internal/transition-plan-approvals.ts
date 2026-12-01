import { InvalidTransitionError } from '@ccwis/contracts';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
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
import { type CaseworkCheck, SERVICE_CASE_RECORD } from '../casework.api.js';
import { checkSupervisor } from './case-closure-extras.js';
import { assertFamilyWorker, caseworkHours, loadCase } from './casework.store.js';
import { TRANSITION_PLAN_FORM } from './transition-plan-snapshot.js';
import { TransitionPlanService } from './transition-plan.service.js';
import {
  auditPlan,
  EDITABLE,
  fieldError,
  loadPlan,
  planChecks,
  planVersions,
  TRANSITION_PLAN_KIND,
  TRANSITION_PLAN_WORKFLOW,
  type TransitionPlanActor,
  type TransitionPlanRow,
  updatePlan,
} from './transition-plan.store.js';

/**
 * Increment 240 (OOH-49; B14 "Approval and copies"): Send For Approval goes to the supervisor the
 * worker picks (the status becomes Pending, with a Submission Date); the supervisor approves it
 * ("Please confirm decision : Approved"; the Approval Date is set and the previous approved version
 * becomes Historic) or returns it, here or in the approvals inbox.
 */
@Injectable()
export class TransitionPlanApprovals implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: TransitionPlanService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [TRANSITION_PLAN_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  /** The submit guards of a version (shown as the checklist while it is editable). */
  async checks(tx: Tx, plan: TransitionPlanRow): Promise<CaseworkCheck[]> {
    const form = plan.formVersion
      ? await this.defs.formAt(tx, TRANSITION_PLAN_FORM, plan.formVersion)
      : (await this.defs.form(tx, TRANSITION_PLAN_FORM)).definition;
    const minAge = await this.plans.minAge(tx);
    const age = await this.plans.ageOf(tx, plan.youthPersonId);
    return planChecks(form, plan, age !== null && age >= minAge, minAge);
  }

  /** Send For Approval: to the chosen supervisor, with the automatic fields frozen. */
  submit(who: TransitionPlanActor, planId: string, supervisorId: string | undefined) {
    return this.uow.run(who.actor, async (tx) => {
      const plan = await loadPlan(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, who.actor.userId, who.caps);
      if (!EDITABLE.includes(plan.status))
        throw new InvalidTransitionError(`A youth transition plan that is ${plan.status} cannot be sent.`);
      if (!supervisorId) throw fieldError('supervisorId', 'REQUIRED', 'Choose a supervisor.');
      await checkSupervisor(tx, this.users, who.actor.userId, supervisorId);
      const definition = await this.defs.workflowAt(tx, TRANSITION_PLAN_WORKFLOW, plan.workflowVersion);
      const checks = await this.checks(tx, plan);
      const next = planTransition(
        definition,
        plan.status,
        'submit',
        { userId: who.actor.userId, roles: who.caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      const snapshot = await this.plans.snapshot(tx, who, plan);
      const updated = await updatePlan(tx, plan, {
        status: next.to,
        snapshot,
        snapshotAt: tx.now,
        supervisorId,
        submittedBy: who.actor.userId,
        submittedAt: tx.now,
      });
      const [youth] = await this.persons.summaries(tx, [plan.youthPersonId]);
      const hours = await caseworkHours(tx, this.defs, 'permanency-plan-approval');
      await this.approvals.submit(tx, {
        subjectType: TRANSITION_PLAN_KIND,
        subjectId: plan.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: plan.caseId,
        kind: TRANSITION_PLAN_KIND,
        title: `Youth transition plan v${plan.versionNo} · ${row.caseNumber}`,
        summary: `${youth ? `${youth.givenName} ${youth.familyName}` : 'Youth'} · ${await this.plans.rangeText(tx, plan)}`,
        dueAt: addHours(tx.now, hours.hours),
        assignedTo: supervisorId,
      });
      await auditPlan(tx, plan.caseId, 'casework.transition-plan-submitted', {
        transitionPlanId: plan.id,
        supervisorId,
      });
      return updated;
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
    const definition = await this.defs.workflowAt(tx, TRANSITION_PLAN_WORKFLOW, plan.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, plan.status, action, actor);
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      for (const v of await planVersions(tx, plan.caseId, plan.youthPersonId))
        if (v.status === 'approved' && v.id !== plan.id) await updatePlan(tx, v, { status: 'superseded' });
    }
    await updatePlan(tx, plan, {
      status: next.to,
      decidedBy: actor.userId,
      decidedAt: tx.now,
      decisionNote: note ?? null,
    });
    await auditPlan(
      tx,
      plan.caseId,
      `casework.transition-plan-${action === 'approve' ? 'approved' : 'returned'}`,
      {
        transitionPlanId: plan.id,
        note,
      },
    );
  }
}
