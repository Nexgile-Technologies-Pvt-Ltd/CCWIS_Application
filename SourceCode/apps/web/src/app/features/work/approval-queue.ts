import {
  type DonutSlice,
  dueInfo,
  type KpiRowTile,
  type KpiTile,
  type PriorityAlert,
  type QueueGroup,
  type QueueFilterChip,
  type QueuePill,
  type QueueRowView,
  type RecentItem,
  shortDateTime,
  type StatusTile,
  type Tone,
} from '@ccwis/design/angular';
import type { ApprovalRow } from '../../core/api/queue-types';
import { approvalKind, type InboxTab, TAB_COLUMNS } from './approval-columns';
import { historyWord, returnLabel } from './approval-decision';

/**
 * Increment 257 (look kit rollout, approvals inbox): the pure model behind the inbox's work queue,
 * KPI tiles and rail. Every figure counts the pending decisions the API returned; nothing is
 * estimated. The queue and the grid keep the decision buttons' accessible names of increments
 * 83, 225, 243 and 249 ("Approve <item>", "Review <item>", "Case Connect <item>", "Decide <item>",
 * "Reject <item>", "Return <item>").
 */

/**
 * Increment 225 (OOH-D-5): a Case connect review links to its case with `?connect=<request id>`;
 * the case and request ids, or null for any other item.
 */
export function caseConnectTarget(link: string): { caseId: string; requestId: string } | null {
  const m = /^\/app\/investigation\/cases\/([^/?#]+)\?connect=([^&#]+)/.exec(link);
  return m ? { caseId: m[1]!, requestId: m[2]! } : null;
}

/** Screening is decided on the report; a placement in its review; Case Connect in its dialog. */
export function approveLabel(a: ApprovalRow): string {
  if (a.kind === 'intake.screening') return 'Decide';
  if (a.subjectType === 'casework.placement') return 'Review';
  return caseConnectTarget(a.link) ? 'Case Connect' : 'Approve';
}

/** The decision button: its words and its accessible name (as the grid's row action). */
export const decideAction = (a: ApprovalRow) =>
  a.ownSubmission
    ? { label: 'Your submission', name: `Your submission: ${a.title}` }
    : { label: approveLabel(a), name: `${approveLabel(a)} ${a.title}` };

/** The return button (increment 249): "Reject", "Return to worker" or "Return". */
export const returnAction = (a: ApprovalRow) => ({
  label: returnLabel(a),
  name: `${returnLabel(a)} ${a.title}`,
  disabled: a.ownSubmission || a.kind === 'intake.screening',
});

/** The tabs shown as the work queue: those with the product columns (All and Other, 249's data). */
export const isQueueTab = (tab: InboxTab): boolean => tab !== 'history' && TAB_COLUMNS[tab].set === 'product';

const due = (a: ApprovalRow) => (a.dueAt ? Date.parse(a.dueAt) : null);
const isOverdue = (a: ApprovalRow, now: number) => {
  const d = due(a);
  return d !== null && d < now;
};

/**
 * Increments 82-83: the four status tiles over the queue ("Approvals summary"), shared by the grid
 * and the work queue so their names and counts stay the same.
 */
export function approvalTiles(today: string, now: () => number = Date.now): KpiTile<ApprovalRow>[] {
  return [
    {
      key: 'overdue',
      label: 'Overdue',
      context: 'Past their due time',
      match: (a) => isOverdue(a, now()),
      tone: 'error',
      icon: 'error',
    },
    {
      key: 'today',
      label: 'Due today',
      context: 'Before the end of today',
      match: (a) => Boolean(a.dueAt && a.dueAt.slice(0, 10) === today && Date.parse(a.dueAt) >= now()),
      tone: 'warning',
      icon: 'schedule',
    },
    {
      key: 'mine',
      label: 'Awaiting you',
      context: 'Decisions others submitted',
      match: (a) => !a.ownSubmission,
      tone: 'info',
      icon: 'verified_user',
    },
    {
      key: 'own',
      label: 'Your submissions',
      context: 'Waiting for someone else',
      match: (a) => a.ownSubmission,
      tone: 'neutral',
      icon: 'hourglass_empty',
    },
  ];
}

/** The status tiles with their counts over `rows`. */
export const statusTiles = (
  tiles: readonly KpiTile<ApprovalRow>[],
  rows: readonly ApprovalRow[],
): StatusTile[] =>
  tiles.map((t) => ({
    key: t.key,
    label: t.label,
    count: rows.filter(t.match).length,
    hint: t.context,
    tone: t.tone,
    icon: t.icon,
  }));

/** The queue's two groups by due time: Overdue (pink), then Coming up (blue; no due time too). */
export function queueGroups(now: () => number = Date.now): QueueGroup<ApprovalRow>[] {
  return [
    { key: 'overdue', label: 'Overdue', tone: 'danger', icon: 'error', match: (a) => isOverdue(a, now()) },
    {
      key: 'upcoming',
      label: 'Coming up',
      tone: 'info',
      icon: 'schedule',
      match: (a) => !isOverdue(a, now()),
    },
  ];
}

/** Oldest due first (overdue on top), then those with no due time; ties by submission time. */
export function queueOrder(rows: readonly ApprovalRow[]): ApprovalRow[] {
  return [...rows].sort((a, b) => {
    const da = due(a) ?? Number.MAX_SAFE_INTEGER;
    const db = due(b) ?? Number.MAX_SAFE_INTEGER;
    return da - db || a.submittedAt.localeCompare(b.submittedAt);
  });
}

/**
 * The queue's search ("Search Approvals", as the grid's): every word the row shows, any case. The
 * live walks search by case number, title or summary.
 */
export function searchApprovals(rows: readonly ApprovalRow[], text: string): readonly ApprovalRow[] {
  const q = text.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((a) =>
    [
      a.title,
      a.event || approvalKind(a),
      a.summary,
      a.submittedByName,
      a.assignedToName,
      a.reference,
      a.columns?.caseNumber,
      a.columns?.headOfHousehold,
    ].some((v) => v?.toLowerCase().includes(q)),
  );
}

const caseNumber = (a: ApprovalRow) => a.columns?.caseNumber ?? a.title.split(' · ').pop() ?? a.title;

/** "Safety assessment" from "Safety assessment · CPS-26-00001" when the id link shows the number. */
function what(a: ApprovalRow, id: string): string {
  const suffix = ` · ${id}`;
  return a.title.endsWith(suffix) ? a.title.slice(0, -suffix.length) : a.title;
}

/** The row's pills: who it waits for, the 24-hour flag (202) and the due time. */
export function queuePills(a: ApprovalRow, now: number): QueuePill[] {
  const pills: QueuePill[] = [];
  if (a.ownSubmission) pills.push({ label: 'Your submission', tone: 'neutral' });
  else if (a.assignedToMe) pills.push({ label: 'Assigned to you', tone: 'info' });
  if (a.within)
    pills.push({ label: '24 hour approval', tone: Date.parse(a.within.by) < now ? 'danger' : 'warning' });
  const d = dueInfo(a.dueAt, new Date(now));
  pills.push(d ? { label: d.label, tone: d.tone } : { label: 'No due time', tone: 'neutral' });
  return pills;
}

/** How one pending decision reads in the work queue, with its two decision buttons. */
export function queueRow(a: ApprovalRow, now: number): QueueRowView {
  const id = a.link ? caseNumber(a) : '';
  const decide = decideAction(a);
  const ret = returnAction(a);
  return {
    key: a.id,
    ...(a.link ? { id: { label: id, link: a.link, name: a.title } } : {}),
    title: a.link ? what(a, id) : a.title,
    detail: [
      a.event || approvalKind(a),
      a.summary,
      `Submitted by ${a.submittedByName ?? '—'}, ${shortDateTime(a.submittedAt)}`,
      `Assigned to ${a.assignedToName ?? 'any supervisor'}`,
    ]
      .filter(Boolean)
      .join(' • '),
    pills: queuePills(a, now),
    actions: [
      { key: 'decide', label: decide.label, name: decide.name, primary: true, disabled: a.ownSubmission },
      { key: 'return', label: ret.label, name: ret.name, disabled: ret.disabled },
    ],
  };
}

const GROUP_TILES: readonly { key: string; label: string; icon: string; always: boolean }[] = [
  { key: 'case', label: 'Case decisions', icon: 'folder_open', always: true },
  // Increment 268: shown when a guardianship or adoption decision waits.
  { key: 'guardianship-adoption', label: 'Guardianship and adoption', icon: 'shield', always: false },
  { key: 'assessment', label: 'Assessments', icon: 'assessment', always: true },
  { key: 'finance', label: 'Finance', icon: 'attach_money', always: false },
  { key: 'other', label: 'Other', icon: 'more_horiz', always: false },
];

/**
 * The KPI tiles: pending decisions per queue group (as the tabs: Finance and Other only when they
 * hold items), overdue and assigned to me by name.
 */
export function approvalKpis(rows: readonly ApprovalRow[], now: number): KpiRowTile[] {
  const groups = GROUP_TILES.map((g) => ({
    ...g,
    value: rows.filter((r) => (r.group ?? 'other') === g.key).length,
  }))
    .filter((g) => g.always || g.value)
    .map((g) => ({ key: g.key, label: g.label, value: g.value, hint: 'Pending decisions', icon: g.icon }));
  const overdue = rows.filter((r) => isOverdue(r, now)).length;
  const mine = rows.filter((r) => r.assignedToMe).length;
  return [
    ...groups.map((g) => ({ ...g, tone: 'info' as const })),
    {
      key: 'overdue',
      label: 'Overdue',
      value: overdue,
      hint: 'Past their due time',
      tone: overdue ? 'danger' : 'success',
      icon: overdue ? 'error' : 'check_circle',
    },
    {
      key: 'me',
      label: 'Assigned to me',
      value: mine,
      hint: 'Named to you',
      tone: 'neutral',
      icon: 'person',
    },
    // Mockups 2026-11-06: what you sent that waits for someone else (the 82-83 status tile's count).
    {
      key: 'own',
      label: 'Your submissions',
      value: rows.filter((r) => r.ownSubmission).length,
      hint: 'Waiting for someone else',
      tone: 'info',
      icon: 'hourglass_empty',
    },
  ];
}

const GROUP_TAB: Readonly<Record<string, InboxTab>> = {
  case: 'case',
  'guardianship-adoption': 'guardianship-adoption',
  assessment: 'assessment',
  finance: 'finance',
};

/**
 * Priority alerts: one per queue group with overdue decisions; choosing it opens that group's tab.
 * The alerts name no item, so they never repeat a decision button's or link's name.
 */
export function overdueAlerts(rows: readonly ApprovalRow[], now: number): PriorityAlert[] {
  return GROUP_TILES.map((g) => ({
    g,
    n: rows.filter((r) => (r.group ?? 'other') === g.key && isOverdue(r, now)).length,
  }))
    .filter(({ n }) => n)
    .map(({ g, n }) => ({
      key: GROUP_TAB[g.key] ?? 'other',
      title: `Overdue: ${g.label.toLowerCase()}`,
      detail: `${n} ${n === 1 ? 'decision is' : 'decisions are'} past the due time.`,
    }));
}

/** The queue's kind chips: All, then each kind with its count (largest first). */
export function kindChips(rows: readonly ApprovalRow[]): QueueFilterChip[] {
  return [
    { key: 'all', label: 'All', count: rows.length },
    ...kindSlices(rows).map((s) => ({ key: s.key, label: s.label, count: s.count })),
  ];
}

const SLICE_TONES: readonly Tone[] = ['info', 'success', 'warning', 'neutral', 'error'];

/** The donut: pending decisions by kind, largest first. */
export function kindSlices(rows: readonly ApprovalRow[]): DonutSlice[] {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(approvalKind(r), (counts.get(approvalKind(r)) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label, count], i) => ({
      key: label,
      label,
      count,
      tone: SLICE_TONES[i % SLICE_TONES.length]!,
    }));
}

/** Recent decisions: the three decided last (the last 90 days' records), in the kind's word. */
export function recentDecisions(history: readonly ApprovalRow[]): RecentItem[] {
  return [...history]
    .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
    .slice(0, 3)
    .map((a) => ({
      key: a.id,
      title: a.title,
      ...(a.link ? { link: a.link } : {}),
      detail: [
        historyWord(a),
        a.decidedByName ? `by ${a.decidedByName}` : '',
        a.decidedAt ? shortDateTime(a.decidedAt) : '',
      ]
        .filter(Boolean)
        .join(' · '),
    }));
}
