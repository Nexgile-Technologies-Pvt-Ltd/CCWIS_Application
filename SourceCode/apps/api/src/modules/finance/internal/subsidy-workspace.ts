import {
  subsidyAgreement,
  subsidyAnnualReview,
  subsidyChange,
  subsidyRatePeriod,
  subsidySuspension,
} from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SubsidyAgreementFacts } from './subsidy-agreement-facts.js';
import { sortNotices, subsidyNotices } from './subsidy-notices.js';
import { SUBSIDY_TABLES } from './subsidy-parameters.js';
import type { SubsidyProgram } from './subsidy-rates.js';
import { SubsidyReviewSchedule } from './subsidy-review-schedule.js';

/** Agreements that still run or wait for a decision. */
const OPEN = ['incomplete', 'review', 'approved'];
/** The product default of `notice-days` while an agency's table predates increment 284. */
export const NOTICE_DAYS_DEFAULT = 30;
export const NOTICE_SETTING = 'notice-days';
/** Records waiting for the supervisor. */
const waiting = <T extends { status: string }>(rows: readonly T[]): T[] =>
  rows.filter((r) => r.status === 'review');

/**
 * Increment 284 (GAP2-2, GAP4-23, ADP4-35): the signed-in worker's guardianship and adoption
 * notices (agreement and rate-period ends within the window, lapsed rates, annual reviews due,
 * suspensions not yet decided) and the next annual review of each of their agreements, for the
 * Workspace. Only cases where the user is the family worker; sealed cases are left out.
 */
@Injectable()
export class SubsidyWorkspace {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly schedule: SubsidyReviewSchedule,
    private readonly facts: SubsidyAgreementFacts,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  view(actor: ActorContext, days: number | undefined) {
    return this.uow.run(actor, async (tx) => {
      const today = await this.calendar.today(tx);
      const defaultDays = await this.noticeDays(tx);
      const window = days ?? defaultDays;
      const all = await tx.db.select().from(subsidyAgreement).where(inArray(subsidyAgreement.status, OPEN));
      const facts = await this.cases.readFacts(tx, [...new Set(all.map((a) => a.caseId))]);
      const mine = all.filter((a) => {
        const f = facts.get(a.caseId);
        return f && f.familyWorkerId === actor.userId && !f.sealed;
      });
      const empty = { today, days: window, defaultDays, notices: [], nextReviews: [] };
      if (!mine.length) return empty;
      const ids = mine.map((a) => a.id);
      const [periods, suspensions, reviews] = await Promise.all([
        tx.db.select().from(subsidyRatePeriod).where(inArray(subsidyRatePeriod.agreementId, ids)),
        tx.db.select().from(subsidySuspension).where(inArray(subsidySuspension.agreementId, ids)),
        tx.db.select().from(subsidyAnnualReview).where(inArray(subsidyAnnualReview.agreementId, ids)),
      ]);
      const people = new Map(
        (await this.persons.summaries(tx, [...new Set(mine.map((a) => a.childPersonId))])).map((p) => [
          p.id,
          p,
        ]),
      );
      const notices = [];
      const nextReviews = [];
      for (const a of mine) {
        const nextReviewOn =
          a.status === 'approved'
            ? await this.schedule.nextDue(
                tx,
                a,
                reviews.filter((r) => r.agreementId === a.id),
              )
            : null;
        if (nextReviewOn)
          nextReviews.push({ caseId: a.caseId, childPersonId: a.childPersonId, dueOn: nextReviewOn });
        notices.push(
          ...subsidyNotices({
            today,
            days: window,
            agreement: { ...a, program: a.program as SubsidyProgram },
            periods: periods.filter((p) => p.agreementId === a.id),
            suspensions: suspensions.filter((s) => s.agreementId === a.id),
            nextReviewOn,
          }),
        );
      }
      const child = (id: string) => {
        const p = people.get(id);
        return {
          childName: p ? `${p.givenName} ${p.familyName}`.trim() : '',
          childNumber: p ? String(p.personNumberSeq ?? p.personNumber) : '', // the on-screen Person ID (increment 214)
        };
      };
      return {
        today,
        days: window,
        defaultDays,
        notices: sortNotices(notices).map((n) => ({
          ...n,
          caseNumber: facts.get(n.caseId)?.caseNumber ?? '',
          ...child(n.childPersonId),
        })),
        nextReviews,
      };
    });
  }

  /**
   * The adoption case's rail (ADP4-38): the child's subsidy records waiting for the supervisor —
   * the agreement, rate periods, annual reviews, suspensions and agreement changes — with the
   * Agreement documents sub-tab each opens. The case's read rule applies.
   */
  pending(actor: ActorContext, caseId: string, childPersonId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      await this.facts.assertCanReadCase(tx, caseId, caps);
      const agreements = await tx.db
        .select()
        .from(subsidyAgreement)
        .where(and(eq(subsidyAgreement.caseId, caseId), eq(subsidyAgreement.childPersonId, childPersonId)));
      const ids = agreements.map((a) => a.id);
      if (!ids.length) return { items: [] };
      const [rates, reviews, suspensions, changes] = await Promise.all([
        tx.db.select().from(subsidyRatePeriod).where(inArray(subsidyRatePeriod.agreementId, ids)),
        tx.db.select().from(subsidyAnnualReview).where(inArray(subsidyAnnualReview.agreementId, ids)),
        tx.db.select().from(subsidySuspension).where(inArray(subsidySuspension.agreementId, ids)),
        tx.db.select().from(subsidyChange).where(inArray(subsidyChange.agreementId, ids)),
      ]);
      const item = (
        kind: string,
        sub: string,
        r: { id: string; submittedAt: Date | null },
        on: string | null,
      ) => ({
        kind,
        id: r.id,
        on,
        sentAt: r.submittedAt?.toISOString() ?? null,
        sub,
      });
      const items = [
        ...waiting(agreements).map((r) => item('agreement', 'agreement', r, r.startOn)),
        ...waiting(rates).map((r) => item('rate', 'rates', r, r.beginOn)),
        ...waiting(reviews).map((r) => item('review', 'reviews', r, r.reviewOn)),
        ...waiting(suspensions).map((r) => item('suspension', 'suspensions', r, r.fromOn)),
        ...waiting(changes).map((r) =>
          item(r.kind === 'extension' ? 'extension' : 'switch', 'changes', r, r.effectiveOn),
        ),
      ];
      return { items };
    });
  }

  /** `notice-days` of `finance.subsidy-parameters` (the dashboard's default window). */
  private async noticeDays(tx: Tx): Promise<number> {
    const value = (await this.defs.decide(tx, SUBSIDY_TABLES.parameters, { setting: NOTICE_SETTING }))
      .outputs[0]?.['value'];
    return typeof value === 'number' && value > 0 ? value : NOTICE_DAYS_DEFAULT;
  }
}
