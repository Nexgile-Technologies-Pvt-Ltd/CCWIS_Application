import type { FormDefinition } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCanReadCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import { SubsidyRateChecks } from './subsidy-rate-checks.js';
import { addReviewBlockedReason, defaultReviewOn, reviewRail } from './subsidy-review-rules.js';
import { type ReviewRow, SubsidyAnnualReviews } from './subsidy-reviews.js';
import { effectiveAgreementEnd, type SubsidyProgram } from './subsidy-rates.js';

/** Supervisors and payment staff may read the reviews of cases they oversee (as the rate periods). */
const OVERSIGHT = ['finance.agreement.approve', 'finance.payment.read'];

export interface ReviewQuestion {
  readonly key: string;
  readonly label: string;
  readonly options: readonly { readonly key: string; readonly label: string }[];
}

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41, ADP4-38): the annual reviews of a child's guardianship or
 * adoption agreement as the Annual review step, the adoption case's Annual reviews tab and the rail
 * show them: the reviews grid (review date, approval status), the program's questions, the form's
 * default review date (the current rate period's end), why "+ Annual review" is disabled, the
 * supervisor's decision handle and the rail facts (next review due, last review, waiting review).
 */
@Injectable()
export class SubsidyReviewView {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly reviews: SubsidyAnnualReviews,
    private readonly rates: SubsidyRateChecks,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  forCase(
    actor: ActorContext,
    caseId: string,
    childPersonId: string,
    program: SubsidyProgram,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, caseId, caps),
      });
      const canWork =
        ctx.familyWorkerId === actor.userId &&
        caps.includes('finance.agreement.use') &&
        ctx.status === 'open' &&
        !ctx.sealed;
      const form = await this.reviews.form(tx, program);
      const questions = await this.questions(tx, form.definition);
      const base = {
        caseId,
        caseNumber: ctx.caseNumber,
        childPersonId,
        program,
        canWork,
        form: { key: form.definition.key, version: form.version, questions },
      };
      const a = await this.rates.agreementFor(tx, caseId, childPersonId, program);
      if (!a)
        return {
          ...base,
          agreement: null,
          reviews: [],
          defaults: null,
          addBlockedReason: 'The subsidy agreement must be approved first.',
          rail: null,
        };
      const today = await this.calendar.today(tx);
      const rows = await this.reviews.schedule.reviews(tx, a.id);
      const nextDue = await this.reviews.schedule.nextDue(tx, a, rows);
      const approvedPeriods = (await this.rates.periods(tx, a.id))
        .filter((p) => p.approvedEndOn && (p.status === 'approved' || p.approvalOn))
        .map((p) => ({ beginOn: p.beginOn, endOn: p.approvedEndOn! }));
      const forms = new Map<string, readonly ReviewQuestion[]>([
        [`${form.definition.key}@${form.version}`, questions],
      ]);
      const questionsOf = async (r: ReviewRow) => {
        const k = `${r.formKey}@${r.formVersion}`;
        if (!forms.has(k))
          forms.set(k, await this.questions(tx, await this.reviews.formAt(tx, r.formKey, r.formVersion)));
        return forms.get(k)!;
      };
      const reviews = [];
      for (const r of [...rows].reverse())
        reviews.push(await this.review(tx, actor, r, caps, a, questionsOf));
      return {
        ...base,
        agreement: { id: a.id, status: a.status, startOn: a.startOn, endOn: effectiveAgreementEnd(a) },
        reviews,
        defaults: { reviewOn: defaultReviewOn({ today, approvedPeriods, nextDue }) },
        addBlockedReason: addReviewBlockedReason(a.status, rows),
        rail: reviewRail({ today, nextDueOn: a.status === 'approved' ? nextDue : null, reviews: rows }),
      };
    });
  }

  /** The deep link's facts: which case, child and program an annual review belongs to. */
  locate(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { a } = await this.reviews.load(tx, id);
      const ctx = await this.cases.context(tx, a.caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, a.caseId, caps),
      });
      return { id, agreementId: a.id, caseId: a.caseId, childPersonId: a.childPersonId, program: a.program };
    });
  }

  private async questions(tx: Tx, form: FormDefinition): Promise<ReviewQuestion[]> {
    const out: ReviewQuestion[] = [];
    for (const f of form.sections.flatMap((s) => s.fields)) {
      const options = f.codeTable
        ? (await this.codes.values(tx, f.codeTable)).map((v) => ({ key: v.key, label: v.label }))
        : [];
      out.push({ key: f.key, label: f.label, options });
    }
    return out;
  }

  private async review(
    tx: Tx,
    actor: ActorContext,
    r: ReviewRow,
    caps: readonly string[],
    a: Awaited<ReturnType<SubsidyAnnualReviews['agreement']>>,
    questionsOf: (r: ReviewRow) => Promise<readonly ReviewQuestion[]>,
  ) {
    const pending = r.status === 'review' ? await this.approvals.pendingFor(tx, r.id) : null;
    const mayDecide =
      pending !== null &&
      caps.includes('casework.case.approve') &&
      pending.submittedBy !== actor.userId &&
      (!pending.assignedTo || pending.assignedTo === actor.userId);
    const open = r.status === 'incomplete' || r.status === 'denied';
    return {
      id: r.id,
      version: r.version,
      status: r.status,
      reviewOn: r.reviewOn,
      formKey: r.formKey,
      formVersion: r.formVersion,
      questions: await questionsOf(r),
      answers: r.answers,
      completed: r.completed,
      signer1SignedOn: r.signer1SignedOn,
      signer2SignedOn: r.signer2SignedOn,
      directorSignedOn: r.directorSignedOn,
      signatures: r.signatures,
      decisionNote: r.decisionNote,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      // The guard's open items, so the form can say what is still missing before it is sent.
      missing: open ? (await this.reviews.problems(tx, a, r)).map((p) => p.message) : [],
      approval: mayDecide ? { id: pending.id, version: pending.version } : null,
    };
  }
}
