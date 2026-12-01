import { addDays } from './months.js';
import { effectiveAgreementEnd, type SubsidyProgram } from './subsidy-rates.js';

/** What a workspace notice is about (GAP2-2, GAP4-23, ADP4-35: "Adoption/guardianship notification"). */
export type SubsidyNoticeKind =
  | 'agreement-ending'
  | 'rate-ending'
  | 'rate-lapsed'
  | 'review-due'
  | 'suspension-draft'
  | 'suspension-waiting';

export interface SubsidyNoticeAgreement {
  readonly id: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
  readonly status: string;
  readonly endOn: string | null;
  readonly extendedTo: string | null;
}
export interface SubsidyNoticePeriod {
  readonly beginOn: string;
  readonly endOn: string;
  readonly approvedEndOn: string | null;
  readonly status: string;
}
export interface SubsidyNoticeSuspension {
  readonly id: string;
  readonly fromOn: string;
  readonly status: string;
}

export interface SubsidyNotice {
  readonly kind: SubsidyNoticeKind;
  readonly agreementId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
  /** The date the notice is about (end, due date or suspension start). */
  readonly on: string;
  /** Past the date (an overdue review, a rate that lapsed). */
  readonly overdue: boolean;
  /** The suspension it is about, for the link. */
  readonly suspensionId?: string;
}

/**
 * Increment 284 (GAP2-2, GAP4-23, ADP4-35): the worker's guardianship and adoption notices, from the
 * records only — the agreement's end (the renewal deadline) and the current rate period's end within
 * the window (`notice-days`, `finance.subsidy-parameters`), a rate that lapsed with no next period
 * while the agreement runs, the next annual review due within the window (or overdue), and the
 * suspensions still a draft or waiting for the supervisor. Only an approved agreement has dates in
 * force; a period that is not denied and begins after the current one means the renewal is under way.
 */
export function subsidyNotices(input: {
  readonly today: string;
  readonly days: number;
  readonly agreement: SubsidyNoticeAgreement;
  readonly periods: readonly SubsidyNoticePeriod[];
  readonly nextReviewOn: string | null;
  readonly suspensions: readonly SubsidyNoticeSuspension[];
}): SubsidyNotice[] {
  const { today, agreement: a } = input;
  const until = addDays(today, input.days);
  const base = { agreementId: a.id, caseId: a.caseId, childPersonId: a.childPersonId, program: a.program };
  const out: SubsidyNotice[] = [];
  for (const s of input.suspensions) {
    if (s.status === 'incomplete' || s.status === 'review')
      out.push({
        ...base,
        kind: s.status === 'review' ? 'suspension-waiting' : 'suspension-draft',
        on: s.fromOn,
        overdue: false,
        suspensionId: s.id,
      });
  }
  if (a.status !== 'approved') return out;
  const end = effectiveAgreementEnd(a);
  if (end && end >= today && end <= until)
    out.push({ ...base, kind: 'agreement-ending', on: end, overdue: false });
  const inForce = input.periods
    .filter((p) => p.approvedEndOn !== null && p.status !== 'denied')
    .map((p) => p.approvedEndOn!)
    .sort()
    .at(-1);
  const renewing = (after: string) =>
    input.periods.some((p) => p.status !== 'denied' && p.beginOn > after && p.approvedEndOn === null);
  if (inForce && (!end || inForce < end) && !renewing(inForce)) {
    if (inForce >= today && inForce <= until)
      out.push({ ...base, kind: 'rate-ending', on: inForce, overdue: false });
    else if (inForce < today) out.push({ ...base, kind: 'rate-lapsed', on: inForce, overdue: true });
  }
  if (input.nextReviewOn && input.nextReviewOn <= until)
    out.push({ ...base, kind: 'review-due', on: input.nextReviewOn, overdue: input.nextReviewOn < today });
  return out;
}

/** Soonest first; overdue ones lead. */
export function sortNotices<T extends Pick<SubsidyNotice, 'on' | 'overdue'>>(notices: readonly T[]): T[] {
  return [...notices].sort((x, y) => Number(y.overdue) - Number(x.overdue) || x.on.localeCompare(y.on));
}
