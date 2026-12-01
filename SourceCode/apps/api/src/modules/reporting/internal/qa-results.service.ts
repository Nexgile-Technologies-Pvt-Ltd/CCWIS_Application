import { qaCycle, qaReview } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCanReadCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { QA_CYCLE_RECORD } from '../reporting.api.js';
import {
  type ItemRating,
  instrumentItems,
  instrumentOutcomes,
  NEEDS_IMPROVEMENT,
  NOT_APPLICABLE,
  type OutcomeRating,
  STRENGTH,
} from './qa-instrument.js';
import { instrumentOf, loadCycle, reviewSetting } from './qa-store.js';

/** The answers of the instrument's findings section the case team sees with a finished review. */
const FINDINGS = ['findings', 'correctiveAction', 'correctiveActionDue'];

/**
 * QA review results (increments 52, 163): the cycle's auditable log, the aggregate of approved
 * reviews per item and per outcome, and the finished reviews of one case for its worker and
 * supervisor when the agency shares them (`reporting.qa-review-settings` share-with-case-team).
 */
@Injectable()
export class QaResultsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  /** Per item, the count of each rating; per outcome, the count of each outcome rating (approved reviews). */
  results(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const cycle = await loadCycle(tx, id);
      const instrument = await instrumentOf(tx, this.defs, cycle);
      const reviews = await tx.db.select().from(qaReview).where(eq(qaReview.cycleId, id));
      const approved = reviews.filter((r) => r.status === 'approved' && r.itemRatings);
      const statuses: Record<string, number> = {};
      for (const r of reviews) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
      const itemCount = (key: string, rating: string) =>
        approved.filter((r) => (r.itemRatings as Record<string, ItemRating>)[key]?.rating === rating).length;
      return {
        cycle: { id: cycle.id, name: cycle.name, status: cycle.status },
        instrument: { key: instrument.key, version: instrument.version },
        reviewCount: reviews.length,
        approvedCount: approved.length,
        statuses,
        items: instrumentItems(instrument.form).map((i) => ({
          key: i.key,
          label: i.label,
          outcome: i.outcome,
          strength: itemCount(i.key, STRENGTH),
          needsImprovement: itemCount(i.key, NEEDS_IMPROVEMENT),
          notApplicable: itemCount(i.key, NOT_APPLICABLE),
        })),
        outcomes: instrumentOutcomes(instrument.form).map((o) => {
          const ratings: Record<string, number> = {};
          for (const r of approved) {
            const rating = (r.outcomeRatings as Record<string, OutcomeRating> | null)?.[o.key]?.rating;
            if (rating) ratings[rating] = (ratings[rating] ?? 0) + 1;
          }
          return { ...o, ratings };
        }),
      };
    });
  }

  /**
   * The finished reviews of a case, for those who read the case (its worker, its supervisor, staff
   * overseeing it in their data scope), when the agency shares them; approved reviews only.
   */
  caseReviews(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      assertCanReadCase(await this.cases.context(tx, caseId), tx.actor, caps);
      const shared = (await reviewSetting(tx, this.defs, 'share-with-case-team')) === 'after-approval';
      if (!shared) return { shared, reviews: [] };
      const rows = await tx.db
        .select({ review: qaReview, cycle: qaCycle })
        .from(qaReview)
        .innerJoin(qaCycle, eq(qaCycle.id, qaReview.cycleId))
        .where(and(eq(qaReview.caseId, caseId), eq(qaReview.status, 'approved')))
        .orderBy(desc(qaReview.completedAt));
      const names = await this.users.names(
        tx,
        rows.flatMap(({ review }) => (review.reviewerId ? [review.reviewerId] : [])),
      );
      const reviews = [];
      for (const { review: r, cycle } of rows) {
        const instrument = await instrumentOf(tx, this.defs, cycle);
        const ratings = (r.itemRatings ?? {}) as Record<string, ItemRating>;
        const outcomes = (r.outcomeRatings ?? {}) as Record<string, OutcomeRating>;
        const answers = (r.answers ?? {}) as Record<string, unknown>;
        reviews.push({
          id: r.id,
          cycleName: cycle.name,
          periodFrom: cycle.periodFrom,
          periodTo: cycle.periodTo,
          reviewerName: r.reviewerId ? (names[r.reviewerId] ?? null) : null,
          approvedAt: r.completedAt,
          outcome: r.outcome,
          outcomes: instrumentOutcomes(instrument.form).map((o) => ({
            ...o,
            rating: outcomes[o.key]?.rating ?? null,
          })),
          items: instrumentItems(instrument.form).map((i) => ({
            key: i.key,
            label: i.label,
            outcome: i.outcome,
            rating: ratings[i.key]?.rating ?? null,
            rationale:
              typeof answers[`${i.key}-rationale`] === 'string' ? answers[`${i.key}-rationale`] : null,
          })),
          findings: Object.fromEntries(FINDINGS.map((k) => [k, answers[k] ?? null])),
        });
      }
      return { shared, reviews };
    });
  }

  /** The auditable log: the criteria, the seed, and every review with its ratings, answers and decision. */
  log(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const cycle = await loadCycle(tx, id);
      const reviews = await tx.db
        .select()
        .from(qaReview)
        .where(eq(qaReview.cycleId, id))
        .orderBy(asc(qaReview.caseNumber));
      const names = await this.users.names(
        tx,
        reviews.flatMap((r) => [r.reviewerId, r.decidedBy].filter((x): x is string => !!x)),
      );
      const entries = [];
      for (const r of reviews)
        entries.push({
          caseNumber: r.caseNumber,
          status: r.status,
          reviewer: r.reviewerId ? (names[r.reviewerId] ?? r.reviewerId) : null,
          assignedAt: r.assignedAt,
          submittedAt: r.submittedAt,
          completedAt: r.completedAt,
          decidedBy: r.decidedBy ? (names[r.decidedBy] ?? r.decidedBy) : null,
          decisionNote: r.decisionNote,
          outcome: r.outcome,
          outcomeRatings: r.outcomeRatings,
          // Before increment 163 the answers lived only in the form response.
          answers: r.answers ?? (r.responseId ? (await this.responses.get(tx, r.responseId)).answers : null),
        });
      await tx.audit({
        action: 'reporting.qa-log-exported',
        entityType: QA_CYCLE_RECORD,
        entityId: id,
        after: {},
      });
      return {
        cycle: {
          name: cycle.name,
          criteria: cycle.criteria,
          sampleSize: cycle.sampleSize,
          seed: cycle.seed,
          poolSize: cycle.poolSize,
          sampledAt: cycle.sampledAt,
          closedAt: cycle.closedAt,
          status: cycle.status,
          periodFrom: cycle.periodFrom,
          periodTo: cycle.periodTo,
          instrumentKey: cycle.instrumentKey,
          instrumentVersion: cycle.instrumentVersion,
        },
        reviews: entries,
      };
    });
  }
}
