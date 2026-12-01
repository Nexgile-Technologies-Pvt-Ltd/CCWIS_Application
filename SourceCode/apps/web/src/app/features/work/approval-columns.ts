import { dueInfo, type GridColumn, shortDateTime } from '@ccwis/design/angular';
import type { ApprovalRow } from '../../core/api/ccwis-api';
import { historyWord } from './approval-decision';

const KIND_LABEL: Record<string, string> = {
  'intake.screening': 'Screening decision',
  'investigation.assessment': 'Assessment approval',
  'investigation.case-request': 'Case request',
  'investigation.completion': 'Case completion',
};

/** "finance.receivable-write-off" → "Receivable write off", for kinds without a label. */
const humanize = (kind: string) => {
  const last = kind.split('.').pop() ?? kind;
  const words = last.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Increment 94: the inbox tabs by `work.inbox-groups` (moved here in increment 197). */
export type InboxTab =
  'all' | 'case' | 'guardianship-adoption' | 'assessment' | 'removal' | 'finance' | 'other' | 'history';
/**
 * Increment 202: with an icon each (USWDS sprite names). Mockups 2026-11-06: Removal, the child
 * removal decisions of the Cases group on a tab of their own (shown only when one is waiting).
 */
export const INBOX_TABS: [InboxTab, string, string][] = [
  ['all', 'All pending', 'list'],
  ['case', 'Cases pending approval', 'folder_open'],
  // Increment 268 (GAP1-26, GAP2-13, GAP3-14): guardianship and adoption decisions, shown when one waits.
  ['guardianship-adoption', 'Guardianship and adoption pending approval', 'shield'],
  ['assessment', 'Assessments pending approval', 'assessment'],
  ['removal', 'Removal', 'cancel'],
  ['finance', 'Finance pending approval', 'attach_money'],
  ['other', 'Other pending approval', 'more_horiz'],
  ['history', 'All approval records', 'history'],
];

/** Mockups 2026-11-06: the approval kinds the Removal tab lists (a removal and its exit). */
export const REMOVAL_KINDS: readonly string[] = ['casework.removal', 'casework.removal-exit'];

/** Whether a pending decision belongs on a tab: its queue group, or Removal by kind. */
export function inInboxTab(tab: InboxTab, a: ApprovalRow): boolean {
  if (tab === 'all') return true;
  if (tab === 'removal') return REMOVAL_KINDS.includes(a.kind);
  return (a.group ?? 'other') === tab;
}

/** What an approval is, in words (moved from approvals.component.ts in increment 197). */
export const approvalKind = (a: ApprovalRow): string => KIND_LABEL[a.kind] ?? humanize(a.kind);

const dash = (v: string | null | undefined) => v || '—';
const caseNumber = (a: ApprovalRow) => a.columns?.caseNumber ?? a.title.split(' · ').pop() ?? a.title;

/**
 * Increment 156 (CJAMS CASE PENDING APPROVAL, v3 45m50s): CASE NUMBER (link), PURCHASE AUTH ID,
 * HEAD OF HOUSEHOLD, RECEIVED DATE & TIME, SUBMITTED DATE & TIME, SERVICE TYPE, SERVICE SUB TYPE,
 * EVENT DESCRIPTION. The product keeps who it went to, the due time and the decision actions after them.
 */
export function caseInboxColumns(kind: (a: ApprovalRow) => string): GridColumn<ApprovalRow>[] {
  return [
    { key: 'case', label: 'Case number', value: caseNumber, link: (a) => a.link },
    { key: 'pa', label: 'Purchase auth ID', value: (a) => dash(a.reference) },
    { key: 'hoh', label: 'Head of household', value: (a) => dash(a.columns?.headOfHousehold) },
    {
      key: 'received',
      label: 'Received date & time',
      value: (a) => (a.columns?.receivedAt ? shortDateTime(a.columns.receivedAt) : '—'),
      sortValue: (a) => a.columns?.receivedAt ?? '',
    },
    {
      key: 'submitted',
      label: 'Submitted date & time',
      value: (a) => shortDateTime(a.submittedAt),
      sortValue: (a) => a.submittedAt,
    },
    { key: 'type', label: 'Service type', value: (a) => dash(a.columns?.serviceType) },
    { key: 'subType', label: 'Service sub type', value: (a) => dash(a.columns?.serviceSubType) },
    { key: 'event', label: 'Event description', value: (a) => a.event || kind(a) },
  ];
}

/** "5 h 20 min", "45 min": a span in words. */
const span = (ms: number) => {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
};

/**
 * Increment 202 (A-12): the "24 hour approval" flag in words, from the configurable rule
 * `work.approval-24h` — "Yes, 5 h left: <reason>", "Yes, overdue by 2 h: <reason>" or "No".
 */
export function fastDecision(a: ApprovalRow, now: number): string {
  if (!a.within) return 'No';
  const left = Date.parse(a.within.by) - now;
  const when = left >= 0 ? `${span(left)} left` : `overdue by ${span(left)}`;
  return `Yes, ${when}${a.within.reason ? `: ${a.within.reason}` : ''}`;
}

/** Its icon (decorative: the words say it): overdue, or a decision due soon. */
export const fastDecisionIcon = (a: ApprovalRow, now: number): string | null =>
  !a.within ? null : Date.parse(a.within.by) < now ? 'error' : 'alarm';

/**
 * Increment 156 (CJAMS ASSESSMENTS PENDING APPROVAL, v3 43m44s): CASE NUMBER, INTAKE NUMBER, HEAD OF
 * HOUSEHOLD, SUBMITTED BY, SUBMITTED DATE & TIME, TYPE, SUB TYPE (the template), 24 HOUR APPROVAL and
 * COMMENTS. Increment 202: "24 HOUR APPROVAL" from the rule `work.approval-24h` (owner decision Q6),
 * with the time left or overdue; the case number opens the instance itself (A-13), when the viewer
 * can open the case.
 */
export function assessmentInboxColumns(now: () => number = Date.now): GridColumn<ApprovalRow>[] {
  return [
    { key: 'case', label: 'Case number', value: caseNumber, link: (a) => a.link },
    { key: 'intake', label: 'Intake number', value: (a) => dash(a.columns?.intakeNumber) },
    { key: 'hoh', label: 'Head of household', value: (a) => dash(a.columns?.headOfHousehold) },
    { key: 'by', label: 'Submitted by', value: (a) => a.submittedByName ?? '—' },
    {
      key: 'submitted',
      label: 'Submitted date & time',
      value: (a) => shortDateTime(a.submittedAt),
      sortValue: (a) => a.submittedAt,
    },
    { key: 'type', label: 'Type', value: () => 'Assessment' },
    { key: 'subType', label: 'Sub type', value: (a) => dash(a.subType ?? a.title.split(' · ')[0]) },
    {
      key: 'h24',
      label: '24 hour approval',
      value: (a) => fastDecision(a, now()),
      icon: (a) => fastDecisionIcon(a, now()),
      // Flagged first, the nearest deadline first.
      sortValue: (a) => (a.within ? Date.parse(a.within.by) : Number.MAX_SAFE_INTEGER),
    },
    { key: 'comments', label: 'Comments', value: (a) => dash(a.comments) },
  ];
}

/** Increment 249: the column sets a tab can start with. */
export type InboxColumnSet = 'case' | 'assessment' | 'product';

/**
 * Increment 249 (moved from approvals.component.ts; data): each pending tab's columns, as the
 * CJAMS set it starts with and the product columns kept after it (by key, in the product order).
 * Cases and Assessments keep who it went to and the due time (156); Finance lists purchase
 * authorizations with the B13 columns, then the summary the other finance items need (238); All
 * and Other show the product columns. An empty `keep` with the product set keeps every column.
 */
export const TAB_COLUMNS: Readonly<
  Record<Exclude<InboxTab, 'history'>, { readonly set: InboxColumnSet; readonly keep: readonly string[] }>
> = {
  all: { set: 'product', keep: [] },
  case: { set: 'case', keep: ['to', 'due'] },
  'guardianship-adoption': { set: 'case', keep: ['to', 'due'] },
  assessment: { set: 'assessment', keep: ['to', 'due'] },
  removal: { set: 'product', keep: [] },
  finance: { set: 'case', keep: ['summary', 'to', 'due'] },
  other: { set: 'product', keep: [] },
};

/** A pending tab's columns from `TAB_COLUMNS`, with the decision actions last. */
export function inboxColumns(
  tab: Exclude<InboxTab, 'history'>,
  product: readonly GridColumn<ApprovalRow>[],
  actions: readonly GridColumn<ApprovalRow>[],
  kind: (a: ApprovalRow) => string,
  now: () => number = Date.now,
): GridColumn<ApprovalRow>[] {
  const { set, keep } = TAB_COLUMNS[tab];
  if (set === 'product') return [...product, ...actions];
  const lead = set === 'case' ? caseInboxColumns(kind) : assessmentInboxColumns(now);
  return [...lead, ...product.filter((c) => keep.includes(c.key)), ...actions];
}

/** The product columns (moved from approvals.component.ts in increment 249). */
export function productColumns(kind: (a: ApprovalRow) => string): GridColumn<ApprovalRow>[] {
  return [
    { key: 'title', label: 'Item', value: (a) => a.title, link: (a) => a.link },
    { key: 'event', label: 'Event', value: (a) => a.event || kind(a) },
    { key: 'summary', label: 'Summary', value: (a) => a.summary },
    { key: 'by', label: 'Submitted by', value: (a) => a.submittedByName ?? '—' },
    { key: 'to', label: 'Assigned to', value: (a) => a.assignedToName ?? 'Any supervisor' },
    {
      key: 'submitted',
      label: 'Submitted',
      value: (a) => shortDateTime(a.submittedAt),
      sortValue: (a) => a.submittedAt,
    },
    {
      key: 'due',
      label: 'Due',
      value: (a) => dueInfo(a.dueAt)?.label ?? '—',
      sortValue: (a) => a.dueAt ?? '',
    },
  ];
}

/**
 * "All approval records" (increment 94; moved here in 249): the decision in the kind's own word
 * ("Rejected", "Returned to worker") from `work.approval-decisions`.
 */
export function historyColumns(kind: (a: ApprovalRow) => string): GridColumn<ApprovalRow>[] {
  return [
    { key: 'title', label: 'Item', value: (a) => a.title, link: (a) => a.link },
    { key: 'event', label: 'Event', value: (a) => a.event || kind(a) },
    { key: 'by', label: 'Submitted by', value: (a) => a.submittedByName ?? '—' },
    {
      key: 'submitted',
      label: 'Submitted',
      value: (a) => shortDateTime(a.submittedAt),
      sortValue: (a) => a.submittedAt,
    },
    { key: 'status', label: 'Decision', value: (a) => historyWord(a) },
    { key: 'decidedBy', label: 'Decided by', value: (a) => a.decidedByName ?? '—' },
    {
      key: 'decidedAt',
      label: 'Decided',
      value: (a) => (a.decidedAt ? shortDateTime(a.decidedAt) : '—'),
      sortValue: (a) => a.decidedAt ?? '',
    },
    { key: 'note', label: 'Note', value: (a) => a.note ?? '' },
  ];
}
