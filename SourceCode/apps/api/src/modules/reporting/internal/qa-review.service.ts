import { ValidationError } from '@ccwis/contracts';
import { qaCycle, qaReview } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNotNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  SERVICE_CASES,
  type SamplingCase,
  type SamplingCriteria,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { QA_CYCLE_RECORD } from '../reporting.api.js';
import { applicabilityOf, seedFrom } from './qa-instrument.js';
import { drawSample, drawStratified } from './qa-sample.js';
import {
  APPLICABILITY,
  type Cycle,
  instrumentOf,
  loadCycle,
  REVIEW_WORKFLOW,
  reviewSetting,
} from './qa-store.js';

const WORKFLOW = 'reporting.qa-cycle';
const SAMPLING = 'reporting.qa-sampling';
/** QA reviewers read the sampled cases with this capability while the cycle is open (Q52-2). */
export const QA_CASE_READ = 'casework.case.qa-read';

/** Increment 63 (Q52-1): a fixed number of cases from each group; increment 163 adds the team. */
export interface Strata {
  readonly by: 'program-area' | 'case-type' | 'county' | 'team';
  readonly perGroup: number;
}
/** Increment 163: the counties to sample from (under `casework.case-county`), besides the case filters. */
export type CycleCriteria = Omit<SamplingCriteria, 'periodFrom' | 'periodTo'> & {
  readonly strata?: Strata | undefined;
  readonly counties?: readonly string[] | undefined;
};
export interface CycleInput {
  readonly name: string;
  readonly criteria: CycleCriteria;
  readonly sampleSize: number;
  readonly periodFrom?: string | undefined;
  readonly periodTo?: string | undefined;
}

/**
 * QA case review cycles (Minnesota RFP flow `mn-wf-qa-case-review`, FR6.4, FR6.5; increments 52,
 * 63, 163). The QA lead sets the period under review, the criteria and the sample size and draws the
 * sample once: the eligible cases, less those reviewed in a cycle sampled within the exclusion
 * period (FR6.4), shuffled with a seed taken from the cycle's id and recorded (FR6.5), so the sample
 * can be reproduced. Each sampled case gets a review on the cycle's instrument (fixed at creation)
 * with the items that apply to it; reviews are worked in `QaReviewWorkService`. The lead closes the
 * cycle when every review is approved.
 */
@Injectable()
export class QaReviewService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  private async setting(tx: Tx, setting: string): Promise<number> {
    return Number((await this.defs.decide(tx, SAMPLING, { setting })).outputs[0]?.['value'] ?? 0);
  }

  cycles(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const cycles = await tx.db.select().from(qaCycle).orderBy(desc(qaCycle.createdAt));
      const reviews = cycles.length
        ? await tx.db
            .select({ cycleId: qaReview.cycleId, status: qaReview.status })
            .from(qaReview)
            .where(
              inArray(
                qaReview.cycleId,
                cycles.map((c) => c.id),
              ),
            )
        : [];
      return cycles.map((c) => {
        const own = reviews.filter((r) => r.cycleId === c.id);
        return {
          ...c,
          reviewCount: own.length,
          completedCount: own.filter((r) => r.status === 'approved').length,
        };
      });
    });
  }

  create(actor: ActorContext, input: CycleInput) {
    return this.uow.run(actor, async (tx) => {
      const max = await this.setting(tx, 'max-sample');
      // With strata, the size is per group (each group is capped the same way).
      if (input.criteria.strata && input.criteria.strata.perGroup !== input.sampleSize) {
        const message = 'With groups, the sample size is the number of cases per group.';
        throw new ValidationError(message, [{ field: 'sampleSize', code: 'INVALID', message }]);
      }
      if (input.sampleSize > max) {
        const message = `The sample can be at most ${max} cases.`;
        throw new ValidationError(message, [{ field: 'sampleSize', code: 'INVALID', message }]);
      }
      if (input.periodFrom && input.periodTo && input.periodFrom > input.periodTo) {
        const message = 'The period under review ends before it starts.';
        throw new ValidationError(message, [{ field: 'periodTo', code: 'INVALID', message }]);
      }
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const review = await this.defs.currentWorkflow(tx, REVIEW_WORKFLOW);
      const instrumentKey = await reviewSetting(tx, this.defs, 'instrument');
      const instrument = await this.defs.form(tx, instrumentKey);
      const [row] = await tx.db
        .insert(qaCycle)
        .values({
          agencyId: actor.agencyId,
          name: input.name.trim(),
          criteria: input.criteria,
          sampleSize: input.sampleSize,
          status: definition.initial,
          workflowVersion: version,
          instrumentKey,
          instrumentVersion: instrument.version,
          reviewWorkflowVersion: review.version,
          periodFrom: input.periodFrom ?? null,
          periodTo: input.periodTo ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'reporting.qa-cycle-created',
        entityType: QA_CYCLE_RECORD,
        entityId: row!.id,
        after: { ...input, instrumentKey, instrumentVersion: instrument.version },
      });
      return row;
    });
  }

  detail(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const cycle = await loadCycle(tx, id);
      const reviews = await tx.db
        .select()
        .from(qaReview)
        .where(eq(qaReview.cycleId, id))
        .orderBy(asc(qaReview.caseNumber));
      const names = await this.users.names(
        tx,
        reviews.flatMap((r) => (r.reviewerId ? [r.reviewerId] : [])),
      );
      const instrument = await instrumentOf(tx, this.defs, cycle);
      return {
        ...cycle,
        instrument: { key: instrument.key, version: instrument.version },
        reviews: reviews.map((r) => ({
          id: r.id,
          version: r.version,
          caseId: r.caseId,
          caseNumber: r.caseNumber,
          status: r.status,
          reviewerId: r.reviewerId,
          reviewerName: r.reviewerId ? (names[r.reviewerId] ?? null) : null,
          assignedAt: r.assignedAt,
          submittedAt: r.submittedAt,
          completedAt: r.completedAt,
          outcome: r.outcome,
          outcomeRatings: r.outcomeRatings,
        })),
      };
    });
  }

  /** Draws the sample once, seeded from the cycle id (FR6.5), leaving out recently reviewed cases (FR6.4). */
  sample(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const cycle = await loadCycle(tx, id);
      const next = await this.plan(tx, cycle, 'sample', actor, caps);
      const since = new Date(tx.now);
      since.setUTCMonth(since.getUTCMonth() - (await this.setting(tx, 'exclude-months')));
      const recent = await tx.db
        .select({ caseId: qaReview.caseId })
        .from(qaReview)
        .innerJoin(qaCycle, eq(qaCycle.id, qaReview.cycleId))
        .where(and(isNotNull(qaCycle.sampledAt), gte(qaCycle.sampledAt, since)));
      const excluded = new Set(recent.map((r) => r.caseId));
      const criteria = cycle.criteria as CycleCriteria;
      const eligible = (
        await this.cases.casesForSampling(tx, {
          ...criteria,
          periodFrom: cycle.periodFrom ?? undefined,
          periodTo: cycle.periodTo ?? undefined,
        })
      ).filter((c) => !excluded.has(c.id));
      const pool = criteria.counties?.length
        ? await this.inCounties(tx, eligible, criteria.counties)
        : eligible;
      const seed = seedFrom(cycle.id);
      const strata = criteria.strata;
      const groups = strata ? await this.group(tx, pool, strata) : null;
      const chosen = new Set(
        groups
          ? drawStratified(groups, seed, strata!.perGroup)
          : drawSample(
              pool.map((c) => c.id),
              seed,
              cycle.sampleSize,
            ),
      );
      const instrument = await instrumentOf(tx, this.defs, cycle);
      const table = await this.defs.rule(tx, APPLICABILITY);
      const inCare = await this.fosterCare(tx, cycle);
      for (const c of pool.filter((p) => chosen.has(p.id)))
        await tx.db.insert(qaReview).values({
          agencyId: actor.agencyId,
          cycleId: id,
          caseId: c.id,
          caseNumber: c.caseNumber,
          status: 'pending',
          applicability: applicabilityOf(table, instrument.key, instrument.form, {
            fosterCare: inCare.has(c.id),
            caseType: c.caseType,
          }),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      // Q52-2: reviewers holding the capability may read the sampled cases while the cycle is open.
      await this.cases.grantRead(tx, {
        caseIds: [...chosen],
        purpose: 'qa-review',
        referenceId: id,
        capability: QA_CASE_READ,
      });
      await this.save(tx, cycle, { status: next, seed, poolSize: pool.length, sampledAt: tx.now });
      await tx.audit({
        action: 'reporting.qa-sample-drawn',
        entityType: QA_CYCLE_RECORD,
        entityId: id,
        after: {
          seed,
          poolSize: pool.length,
          excluded: excluded.size,
          sampled: chosen.size,
          ...(groups
            ? {
                strata: Object.fromEntries(
                  [...groups].map(([key, ids]) => [
                    key,
                    { pool: ids.length, sampled: ids.filter((x) => chosen.has(x)).length },
                  ]),
                ),
              }
            : {}),
        },
      });
      return loadCycle(tx, id);
    });
  }

  /** The lead closes the cycle once every review is approved; the reviewers' case access ends. */
  close(actor: ActorContext, id: string, note: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const cycle = await loadCycle(tx, id);
      const reviews = await tx.db
        .select({ status: qaReview.status })
        .from(qaReview)
        .where(eq(qaReview.cycleId, id));
      const definition = await this.defs.workflowAt(tx, WORKFLOW, cycle.workflowVersion);
      const next = planTransition(
        definition,
        cycle.status,
        'close',
        { userId: actor.userId, roles: caps },
        (g) => (g === 'reviews-complete' ? reviews.every((r) => r.status === 'approved') : false),
      ).to;
      await this.save(tx, cycle, { status: next, closedAt: tx.now, closeNote: note.trim() });
      await this.cases.revokeReads(tx, id);
      await tx.audit({
        action: 'reporting.qa-cycle-closed',
        entityType: QA_CYCLE_RECORD,
        entityId: id,
        after: { note },
      });
      return loadCycle(tx, id);
    });
  }

  /** Cases with a child in an approved placement during the period under review (or ever, without one). */
  private async fosterCare(tx: Tx, cycle: Cycle): Promise<Set<string>> {
    const from = cycle.periodFrom ? new Date(`${cycle.periodFrom}T00:00:00Z`) : new Date(0);
    const to = cycle.periodTo ? new Date(`${cycle.periodTo}T23:59:59Z`) : tx.now;
    return new Set((await this.cases.placementsOverlapping(tx, from, to)).map((p) => p.caseId));
  }

  private async inCounties(tx: Tx, pool: readonly SamplingCase[], counties: readonly string[]) {
    const out: SamplingCase[] = [];
    for (const c of pool) if (counties.includes((await this.cases.county(tx, c.id)) ?? '')) out.push(c);
    return out;
  }

  /** The pool by stratum; a case's county follows `casework.case-county` (Q63-1, increment 75). */
  private async group(tx: Tx, pool: readonly SamplingCase[], strata: Strata): Promise<Map<string, string[]>> {
    const groups = new Map<string, string[]>();
    for (const c of pool) {
      const key =
        strata.by === 'program-area'
          ? c.programArea
          : strata.by === 'case-type'
            ? c.caseType
            : strata.by === 'team'
              ? (c.orgUnitId ?? 'none')
              : ((await this.cases.county(tx, c.id)) ?? 'unknown');
      groups.set(key, [...(groups.get(key) ?? []), c.id]);
    }
    return groups;
  }

  private async plan(tx: Tx, cycle: Cycle, action: string, actor: ActorContext, caps: readonly string[]) {
    const definition = await this.defs.workflowAt(tx, WORKFLOW, cycle.workflowVersion);
    return planTransition(definition, cycle.status, action, { userId: actor.userId, roles: caps }).to;
  }

  private async save(tx: Tx, cycle: Cycle, changes: Partial<Cycle>) {
    await tx.db
      .update(qaCycle)
      .set({ ...changes, version: cycle.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(qaCycle.id, cycle.id));
  }
}
