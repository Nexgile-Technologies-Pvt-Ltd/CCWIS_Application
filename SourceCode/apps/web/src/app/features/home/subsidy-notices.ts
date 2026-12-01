import type { SubsidyNotice, SubsidyNoticeKind } from '../../core/api/subsidy-workspace-types';

const PROGRAM: Readonly<Record<string, string>> = { adoption: 'Adoption', guardianship: 'Guardianship' };
const NOTE: Readonly<Record<SubsidyNoticeKind, string>> = {
  'agreement-ending': 'Agreement ends (renewal deadline)',
  'rate-ending': 'Subsidy rate period ends',
  'rate-lapsed': 'Subsidy rate ended; no next rate',
  'review-due': 'Annual review due',
  'suspension-draft': 'Suspension of payments to send',
  'suspension-waiting': 'Suspension of payments waiting for approval',
};

/** Increment 284: the notice's program and what it says (GAP2-2 "Notes"). */
export const noticeProgram = (n: Pick<SubsidyNotice, 'program'>) => PROGRAM[n.program] ?? n.program;
export const noticeNote = (n: Pick<SubsidyNotice, 'kind'>) => NOTE[n.kind] ?? n.kind;

/**
 * Where a notice opens (the subsidy records link, increment 284): the adoption case's Agreement
 * documents tab at the notice's sub-tab, or the child's guardianship planning step.
 */
export function noticeLink(n: Pick<SubsidyNotice, 'caseId' | 'kind' | 'program' | 'childPersonId'>): string {
  const sub =
    n.kind === 'review-due'
      ? 'reviews'
      : n.kind.startsWith('suspension')
        ? 'suspensions'
        : n.kind === 'agreement-ending'
          ? 'changes'
          : 'rates';
  return `/app/casework/cases/${n.caseId}/agreement-documents/${sub}?program=${n.program}&child=${n.childPersonId}`;
}

/** The window choices: the agency's default and 30 / 60 / 90 days. */
export function windowChoices(defaultDays: number): number[] {
  return [...new Set([defaultDays, 30, 60, 90])].sort((a, b) => a - b);
}
