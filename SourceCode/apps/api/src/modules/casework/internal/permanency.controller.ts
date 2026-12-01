import { Body, Controller, Get, Headers, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue, TIMERS, type Timers } from '../../workflow/workflow.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { CourtLink } from './court-link.js';
import { permanencyAuditLog } from './permanency-audit-log.js';
import { PERMANENCY_GOAL_TABLE } from '../casework.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  mayDecide,
  overdueDays,
  planReviewStatus,
  proceedTarget,
  reviewDueOn,
  tprSummary,
} from './permanency-plan-facts.js';
import { PermanencyReviews } from './permanency-reviews.js';
import { latestOpenRemovalOn, reviewKey, reviewRule } from './permanency-review-due.js';
import { PermanencyService } from './permanency.service.js';
import { PermanencyQuestions } from './permanency-questions.js';
import { activeRemovals } from './removal.store.js';
import { activeGuardianshipsOn } from './guardianship-activation.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const PlanBody = z.object({
  childPersonId: z.string().uuid(),
  primaryGoal: code,
  concurrentGoal: code.optional(),
  goalSetOn: isoDate,
  targetOn: isoDate.optional(),
  justification: z.string().trim().max(4000).optional(),
  tprException: code.optional(),
  tprExceptionReason: z.string().trim().max(4000).optional(),
  // Increment 178 (CJAMS Permanency Plan).
  concurrentSetOn: isoDate.optional(),
  primaryComments: z.string().trim().max(4000).optional(),
  concurrentComments: z.string().trim().max(4000).optional(),
  achievedOn: isoDate.optional(),
  // Increment 235 (spec part B, B10): Parent 1 Name* and Parent 2 Name.
  parent1PersonId: z.string().uuid().optional(),
  parent2PersonId: z.string().uuid().optional(),
});
const QuestionsBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});
const ReviewBody = z.union([
  z.object({
    reviewedOn: isoDate,
    answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
  }),
  z.object({
    reviewedOn: isoDate,
    remainsAppropriate: z.boolean(),
    progress: z.string().trim().min(5).max(4000),
    barriers: z.string().trim().max(4000).optional(),
  }),
]);
// Increment 235 (B10): End Date, End Reason and Achieved Date are in the plan form.
const EndBody = z.object({ endedOn: isoDate, endReason: code, achievedOn: isoDate.optional() });

const name = (p: { givenName: string; familyName: string } | undefined) =>
  p ? `${p.givenName} ${p.familyName}` : null;

/** Permanency plans on a service case (model2.json `permanency-plan`; increment 12). */
@Controller('casework')
export class PermanencyController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly permanency: PermanencyService,
    private readonly court: CourtLink,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    private readonly questions: PermanencyQuestions,
    // Increment 235 (spec part B, B10).
    private readonly reviewsOf: PermanencyReviews,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  @Get('cases/:id/permanency')
  @RequirePermission('casework.case.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    const who = { userId: a.userId, caps };
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, caps);
      const plans = await this.permanency.plans(tx, id);
      const reviews = await this.reviewsOf.forPlans(
        tx,
        plans.map((x) => x.id),
      );
      const personIds = plans.flatMap((x) => [x.childPersonId, x.parent1PersonId, x.parent2PersonId]);
      const people = await this.persons.summaries(tx, [
        ...new Set(personIds.filter((x): x is string => Boolean(x))),
      ]);
      const person = (pid: string | null) => people.find((x) => x.id === pid);
      const userIds = [
        ...reviews.flatMap((r) => [r.submittedBy, r.decidedBy, r.createdBy]),
        ...plans.map((x) => x.decidedBy),
      ];
      const names = await this.users.names(tx, [...new Set(userIds.filter((x): x is string => Boolean(x)))]);
      const userName = (uid: string | null) => (uid ? (names[uid] ?? 'Unknown user') : null);
      const timeZone = await this.calendar.timeZone(tx);
      const day = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
      const removals = await activeRemovals(tx, id);
      const openTimers = await this.timers.open(tx, id);
      const today = await this.calendar.today(tx);
      const activeGap = await activeGuardianshipsOn(tx, id); // increment 276
      const family = async (goal: string | null) =>
        goal
          ? String((await this.defs.decide(tx, PERMANENCY_GOAL_TABLE, { goal })).outputs[0]?.['family'] ?? '')
          : null;
      const out = [];
      for (const plan of plans) {
        const child = person(plan.childPersonId);
        const mine = reviews.filter((r) => r.planId === plan.id);
        const removedAt = removals
          .filter((r) => r.childPersonId === plan.childPersonId)
          .map((r) => r.removedAt)
          .sort((x, y) => y.getTime() - x.getTime())[0];
        // Increment 265 (decision Q4): PLAN REVIEW DUE DATE from casework.permanency-review-due.
        const rule = await reviewRule(tx, this.defs, plan.status);
        const timer = openTimers.find((t) => t.key === reviewKey(plan.childPersonId));
        const dueOn =
          rule.basis === 'plan-approval'
            ? timer
              ? day(timer.dueAt)
              : null
            : reviewDueOn(rule, {
                latestOpenRemovalOn: await latestOpenRemovalOn(tx, this.calendar, id, plan.childPersonId),
                approvedOn: null,
              });
        const pending = plan.status === 'submitted' ? await this.approvals.pendingFor(tx, plan.id) : null;
        const rights = await this.court.parentalRightsForChild(tx, plan.childPersonId);
        out.push({
          id: plan.id,
          childPersonId: plan.childPersonId,
          childName: name(child) ?? 'Unknown person',
          versionNo: plan.versionNo,
          version: plan.version,
          status: plan.status,
          primaryGoal: plan.primaryGoal,
          concurrentGoal: plan.concurrentGoal,
          goalSetOn: plan.goalSetOn,
          targetOn: plan.targetOn,
          justification: plan.justification,
          tprException: plan.tprException,
          tprExceptionReason: plan.tprExceptionReason,
          decisionNote: plan.decisionNote,
          lastReviewedOn: plan.lastReviewedOn,
          endedOn: plan.endedOn,
          endReason: plan.endReason,
          concurrentSetOn: plan.concurrentSetOn,
          primaryComments: plan.primaryComments,
          concurrentComments: plan.concurrentComments,
          achievedOn: plan.achievedOn,
          // Increment 235 (spec part B, B10).
          parent1PersonId: plan.parent1PersonId,
          parent1Name: name(person(plan.parent1PersonId)),
          parent2PersonId: plan.parent2PersonId,
          parent2Name: name(person(plan.parent2PersonId)),
          removalDate: removedAt ? day(removedAt) : null,
          tpr: tprSummary(rights, plan.parent1PersonId, plan.parent2PersonId),
          reviewDueOn: dueOn,
          reviewStatus: planReviewStatus(plan.status, mine[0]?.status ?? null, dueOn, today),
          // Increment 265: "(144 days overdue)", the approver and the Proceed action.
          reviewOverdueDays: overdueDays(dueOn, today),
          decidedByName: userName(plan.decidedBy),
          proceed: proceedTarget(
            plan.status,
            await family(plan.primaryGoal),
            await family(plan.concurrentGoal),
          ),
          approval: pending && mayDecide(pending, who) ? { id: pending.id, version: pending.version } : null,
          // Increment 276 (GAP2-4, GAP3-7): "(active guardianship assistance)" on the current plan.
          activeGuardianshipOn:
            plan.status === 'approved' ? (activeGap.get(plan.childPersonId) ?? null) : null,
          questions: await this.questions.answers(tx, plan.questionsResponseId),
          checks: ['draft', 'returned'].includes(plan.status) ? await this.permanency.checks(tx, plan) : [],
          reviews: await Promise.all(
            mine.map(async (r) => {
              const waiting = r.status === 'submitted' ? await this.approvals.pendingFor(tx, r.id) : null;
              return {
                id: r.id,
                reviewedOn: r.reviewedOn,
                remainsAppropriate: r.remainsAppropriate,
                progress: r.progress,
                barriers: r.barriers,
                status: r.status,
                submittedByName: userName(r.submittedBy ?? r.createdBy),
                submittedOn: day(r.createdAt),
                reviewedByName: userName(r.decidedBy),
                decidedOn: r.decidedAt ? day(r.decidedAt) : null,
                decisionNote: r.decisionNote,
                approval:
                  waiting && mayDecide(waiting, who) ? { id: waiting.id, version: waiting.version } : null,
              };
            }),
          ),
          courtGoal: plan.status === 'approved' ? await this.courtGoal(tx, id, plan) : null,
        });
      }
      return out;
    });
  }

  /** Increment 235 (spec part B, B10): the Audit Log of the case's permanency plans and reviews. */
  @Get('cases/:id/permanency/audit-log')
  @RequirePermission('casework.case.read', 'read')
  auditLog(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, capabilitiesOf(p.permissions));
      return permanencyAuditLog(tx, { history: this.history, users: this.users }, id);
    });
  }

  @Post('cases/:id/permanency')
  @RequirePermission('casework.case.use', 'use')
  draft(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.permanency.draft(a, id, parseBody(PlanBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 178: the CJAMS permanency plan questions (If-Match). */
  @Put('permanency/:planId/questions')
  @RequirePermission('casework.case.use', 'use')
  saveQuestions(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const answers = parseBody(QuestionsBody, b).answers;
    return this.questions.save(a, planId, answers, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Put('permanency/:planId')
  @RequirePermission('casework.case.use', 'use')
  update(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    // Increment 132 (F4 phase 1): an optional If-Match with the plan's row version.
    return this.permanency.update(
      a,
      planId,
      parseBody(PlanBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('permanency/:planId/transitions/submit')
  @RequirePermission('casework.case.use', 'use')
  submit(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.permanency.submit(a, planId, capabilitiesOf(p.permissions));
  }

  /** Increment 235 (B10): the review goes to the supervisor ("Permanency plan review"). */
  @Post('permanency/:planId/reviews')
  @RequirePermission('casework.case.use', 'use')
  review(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.reviewsOf.submit(a, planId, parseBody(ReviewBody, b), capabilitiesOf(p.permissions));
  }

  @Post('permanency/:planId/transitions/end')
  @RequirePermission('casework.case.use', 'use')
  end(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.permanency.end(a, planId, parseBody(EndBody, b), capabilitiesOf(p.permissions));
  }

  /**
   * The goal of the latest court order, when it differs from the approved plan's primary goal and
   * came after the goal was set: the worker is prompted to start a new plan version (Q12-1).
   */
  private async courtGoal(
    tx: Tx,
    caseId: string,
    plan: { childPersonId: string; primaryGoal: string; goalSetOn: string },
  ) {
    const orders = await this.court.ordersForChild(tx, caseId, plan.childPersonId);
    const latest = [...orders].reverse().find((o) => o.permanencyGoal);
    if (!latest?.permanencyGoal || latest.permanencyGoal === plan.primaryGoal) return null;
    if (latest.orderedOn < plan.goalSetOn) return null;
    return { goal: latest.permanencyGoal, orderedOn: latest.orderedOn };
  }
}
