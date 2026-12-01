import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { casePlan } from '@ccwis/db';
import { type FormResponse, missingRequired } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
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
import { type CaseworkCheck, SERVICE_CASE_RECORD } from '../casework.api.js';
import { CasePlanDue } from './case-plan-due.js';
import { CasePlanSnapshots } from './case-plan-snapshot.js';
import { assertFamilyWorker, caseworkHours, loadCase, members } from './casework.store.js';
import { dayIn } from './ooh-fact-port.js';
import { addDays, addMonths } from './ooh-requirements.js';
import { activeRemovals } from './removal.store.js';
import { validatedForm } from './validated-form.js';

export type CasePlanRow = typeof casePlan.$inferSelect;

export const CASE_PLAN_WORKFLOW = 'casework.case-plan';
export const CASE_PLAN_KIND = 'casework.case-plan';
export const CASE_PLAN_QUESTIONS = 'casework.case-plan-questions';
export const PLAN_TIME_FRAME_TABLE = 'casework.plan-time-frame';
export const CASE_PLAN_REVIEW_TABLE = 'casework.case-plan-review';
const IN_PROGRESS = ['draft', 'submitted', 'returned'];
const EDITABLE = ['draft', 'returned'];

/** The case plan's 6-month review timer of a child (B15). */
export const casePlanReviewKey = (childPersonId: string) => `case-plan-review:${childPersonId}`;

export interface TimeFrame {
  readonly frame: string;
  readonly label: string;
  readonly order: number;
  readonly fromDay: number;
  readonly toDay: number | null;
}

/** Who acts, with the capabilities and permissions the snapshot reads with. */
export interface CasePlanActor {
  readonly actor: ActorContext;
  readonly caps: readonly string[];
  readonly permissions: ReadonlySet<string>;
}

/**
 * Increment 239 (OOH-45, OOH-46, B15): the case plan of a child in out-of-home care. Create a
 * version for a time frame (Draft); Save keeps the numbered answers as a draft and reads the
 * automatic sections again; Submit (the paper-plane button) freezes them and sends the version to
 * the supervisor, who approves (the previous approved version is replaced, the case plan due timer
 * is met and the 6-month review is due) or returns it.
 */
@Injectable()
export class CasePlanService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly snapshots: CasePlanSnapshots,
    private readonly due: CasePlanDue,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [CASE_PLAN_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  /** The time frames of `casework.plan-time-frame` for the case plan, in order. */
  async timeFrames(tx: Tx): Promise<TimeFrame[]> {
    const decided = await this.defs.decide(tx, PLAN_TIME_FRAME_TABLE, { plan: 'case-plan' });
    return decided.outputs
      .map((o) => ({
        frame: String(o['frame']),
        label: String(o['label']),
        order: Number(o['order'] ?? 0),
        fromDay: Number(o['fromDay'] ?? 0),
        toDay: typeof o['toDay'] === 'number' ? o['toDay'] : null,
      }))
      .sort((a, b) => a.order - b.order);
  }

  create(who: CasePlanActor, caseId: string, input: { childPersonId: string; timeFrame: string }) {
    const { actor, caps } = who;
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open') throw new InvalidTransitionError('The case is not open.');
      const people = await members(tx, caseId);
      if (!people.some((p) => p.personId === input.childPersonId && p.roles.includes('child')))
        throw fieldError('childPersonId', 'NOT_A_CHILD', 'Choose a child who is a member of this case.');
      const removedAt = await this.removedAt(tx, caseId, input.childPersonId);
      if (!removedAt)
        throw fieldError('childPersonId', 'NOT_IN_CARE', 'A case plan is for a child removed from home.');
      const frame = (await this.timeFrames(tx)).find((f) => f.frame === input.timeFrame);
      if (!frame) throw fieldError('timeFrame', 'UNKNOWN_TIME_FRAME', 'Choose a time frame from the list.');
      const versions = await this.versions(tx, caseId, input.childPersonId);
      if (versions.some((v) => IN_PROGRESS.includes(v.status)))
        throw new InvalidTransitionError('Finish the case plan version in progress for this child first.');
      const timeZone = await this.calendar.timeZone(tx);
      const removalOn = dayIn(removedAt, timeZone);
      const snapshot = await this.snapshot(tx, who, caseId, input.childPersonId);
      const { definition, version } = await this.defs.currentWorkflow(tx, CASE_PLAN_WORKFLOW);
      const [created] = await tx.db
        .insert(casePlan)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId,
          versionNo: (versions[0]?.versionNo ?? 0) + 1,
          timeFrame: frame.frame,
          periodFrom: addDays(removalOn, frame.fromDay),
          periodTo: frame.toDay === null ? null : addDays(removalOn, frame.toDay),
          status: definition.initial,
          workflowVersion: version,
          snapshot,
          snapshotAt: tx.now,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      await this.audit(tx, caseId, 'casework.case-plan-created', {
        casePlanId: created.id,
        childPersonId: input.childPersonId,
        timeFrame: frame.frame,
      });
      return created;
    });
  }

  /** SAVE: the numbered answers as a draft; the automatic sections are read again. */
  save(who: CasePlanActor, planId: string, answers: FormResponse, expected?: number) {
    return this.work(who, planId, EDITABLE, async (tx, plan) => {
      assertVersion(plan.version, expected, 'case plan');
      const { version } = await validatedForm(
        tx,
        this.defs,
        this.codes,
        CASE_PLAN_QUESTIONS,
        answers,
        {},
        {
          draft: true,
        },
      );
      const snapshot = await this.snapshot(tx, who, plan.caseId, plan.childPersonId);
      const saved = await this.update(tx, plan, {
        answers,
        formVersion: version,
        snapshot,
        snapshotAt: tx.now,
      });
      await this.audit(tx, plan.caseId, 'casework.case-plan-saved', { casePlanId: plan.id });
      return saved;
    });
  }

  /** The paper-plane button: the version goes to the supervisor with its automatic sections frozen. */
  submit(who: CasePlanActor, planId: string) {
    return this.work(who, planId, EDITABLE, async (tx, plan, caseNumber) => {
      const definition = await this.defs.workflowAt(tx, CASE_PLAN_WORKFLOW, plan.workflowVersion);
      const checks = await this.checks(tx, plan);
      const next = planTransition(
        definition,
        plan.status,
        'submit',
        { userId: who.actor.userId, roles: who.caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      const snapshot = await this.snapshot(tx, who, plan.caseId, plan.childPersonId);
      const updated = await this.update(tx, plan, {
        status: next.to,
        snapshot,
        snapshotAt: tx.now,
        submittedBy: who.actor.userId,
        submittedAt: tx.now,
      });
      const frame = (await this.timeFrames(tx)).find((f) => f.frame === plan.timeFrame);
      const [child] = await this.persons.summaries(tx, [plan.childPersonId]);
      const hours = await caseworkHours(tx, this.defs, 'permanency-plan-approval');
      await this.approvals.submit(tx, {
        subjectType: CASE_PLAN_KIND,
        subjectId: plan.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: plan.caseId,
        kind: CASE_PLAN_KIND,
        title: `Case plan v${plan.versionNo} · ${caseNumber}`,
        summary: `${child ? `${child.givenName} ${child.familyName}` : 'Child'} · ${frame?.label ?? plan.timeFrame}`,
        dueAt: addHours(tx.now, hours.hours),
      });
      await this.audit(tx, plan.caseId, 'casework.case-plan-submitted', { casePlanId: plan.id });
      return updated;
    });
  }

  /** The submit guards: the child is still in care and every numbered question is answered. */
  async checks(tx: Tx, plan: CasePlanRow): Promise<CaseworkCheck[]> {
    const inCare = Boolean(await this.removedAt(tx, plan.caseId, plan.childPersonId));
    const form = plan.formVersion
      ? await this.defs.formAt(tx, CASE_PLAN_QUESTIONS, plan.formVersion)
      : (await this.defs.form(tx, CASE_PLAN_QUESTIONS)).definition;
    const missing = missingRequired(form, (plan.answers ?? {}) as FormResponse).length;
    return [
      {
        key: 'child-in-care',
        label: 'The child is in out-of-home care',
        met: inCare,
        detail: inCare ? 'The child has a current removal' : 'The child has no current removal on the case',
      },
      {
        key: 'questions-answered',
        label: 'Every numbered question is answered',
        met: missing === 0,
        detail:
          missing === 0 ? 'All answered' : `${missing} question${missing === 1 ? '' : 's'} not answered`,
      },
    ];
  }

  /** Versions of a case (or of one child), newest first. */
  versions(tx: Tx, caseId: string, childPersonId?: string): Promise<CasePlanRow[]> {
    return tx.db
      .select()
      .from(casePlan)
      .where(
        childPersonId
          ? and(eq(casePlan.caseId, caseId), eq(casePlan.childPersonId, childPersonId))
          : eq(casePlan.caseId, caseId),
      )
      .orderBy(desc(casePlan.versionNo));
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const plan = await this.load(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, CASE_PLAN_WORKFLOW, plan.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, plan.status, action, actor);
    let reviewDueOn: string | null = null;
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      for (const v of await this.versions(tx, plan.caseId, plan.childPersonId))
        if (v.status === 'approved' && v.id !== plan.id) await this.update(tx, v, { status: 'superseded' });
      reviewDueOn = await this.startReview(tx, plan);
      await this.due.satisfy(tx, plan.caseId);
    }
    await this.update(tx, plan, {
      status: next.to,
      decidedBy: actor.userId,
      decidedAt: tx.now,
      decisionNote: note ?? null,
      ...(reviewDueOn ? { reviewDueOn } : {}),
    });
    await this.audit(
      tx,
      plan.caseId,
      `casework.case-plan-${action === 'approve' ? 'approved' : 'returned'}`,
      {
        casePlanId: plan.id,
        note,
        reviewDueOn,
      },
    );
  }

  /** B15: the approved plan is reviewed `reviewMonths` later (the timer of the child's case plan). */
  private async startReview(tx: Tx, plan: CasePlanRow): Promise<string> {
    const decided = await this.defs.decide(tx, CASE_PLAN_REVIEW_TABLE, { plan: 'case-plan' });
    const months = Number(decided.outputs[0]?.['reviewMonths'] ?? 6);
    const reviewDueOn = addMonths(await this.calendar.today(tx), months);
    const key = casePlanReviewKey(plan.childPersonId);
    await this.timers.satisfy(tx, plan.caseId, key);
    const row = await loadCase(tx, plan.caseId);
    const [child] = await this.persons.summaries(tx, [plan.childPersonId]);
    await this.timers.start(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: plan.caseId,
      key,
      label: `Case plan review · ${child ? `${child.givenName} ${child.familyName}` : 'child'} · ${row.caseNumber}`,
      dueAt: new Date(`${reviewDueOn}T12:00:00Z`),
      ...(row.familyWorkerId ? { ownerUserId: row.familyWorkerId } : {}),
      ruleRef: `${decided.tableKey}@v${decided.tableVersion}`,
    });
    return reviewDueOn;
  }

  private async snapshot(tx: Tx, who: CasePlanActor, caseId: string, childPersonId: string) {
    const today = await this.calendar.today(tx);
    const timeZone = await this.calendar.timeZone(tx);
    return this.snapshots.take(tx, { caseId, childPersonId, today, timeZone }, who.permissions);
  }

  /** The child's current removal (submitted, in care or exit requested), latest first. */
  private async removedAt(tx: Tx, caseId: string, childPersonId: string): Promise<Date | null> {
    const mine = (await activeRemovals(tx, caseId)).filter((r) => r.childPersonId === childPersonId);
    return mine.map((r) => r.removedAt).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  }

  async load(tx: Tx, id: string): Promise<CasePlanRow> {
    const [row] = await tx.db.select().from(casePlan).where(eq(casePlan.id, id));
    if (!row) throw new NotFoundError('Case plan not found');
    return row;
  }

  private work<T>(
    who: CasePlanActor,
    planId: string,
    allowed: readonly string[],
    fn: (tx: Tx, plan: CasePlanRow, caseNumber: string) => Promise<T>,
  ): Promise<T> {
    return this.uow.run(who.actor, async (tx) => {
      const plan = await this.load(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, who.actor.userId, who.caps);
      if (!allowed.includes(plan.status))
        throw new InvalidTransitionError(`A case plan that is ${plan.status} cannot be changed here.`);
      return fn(tx, plan, row.caseNumber);
    });
  }

  private async update(tx: Tx, plan: CasePlanRow, set: Partial<typeof casePlan.$inferInsert>) {
    const [updated] = await tx.db
      .update(casePlan)
      .set({ ...set, version: plan.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(casePlan.id, plan.id), eq(casePlan.version, plan.version)))
      .returning();
    if (!updated)
      throw new ConcurrencyConflictError('Someone else changed this case plan. Reload it and try again.');
    return updated;
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}

function fieldError(field: string, code: string, message: string) {
  return new ValidationError(message, [{ field, code, message }]);
}
