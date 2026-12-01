import type {
  DonutSlice,
  PriorityAlert,
  QueueGroup,
  QueueRowView,
  RecentItem,
  Tone,
} from '@ccwis/design/angular';
import { dueWords } from '@ccwis/design/look';
import { shortDate } from '@ccwis/design/time';
import { byStatus, plural } from '../../shared/list-figures';

/**
 * Increment 260 (look kit rollout, reporting): the rail and queue figures of the AFCARS, NYTD and
 * QA list pages, from the lists each page already loads. Pure functions (unit tested); nothing is
 * estimated: a list that did not load draws no widget.
 */

/** A federal file row as the AFCARS and NYTD lists return it. */
export interface FileRow {
  readonly id: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly status: string;
  readonly meetsStandard: boolean;
  readonly createdAt: string;
  readonly dueOn?: string;
}

type StatusOf = (s: string) => { label: string; tone: Tone };

/** Files sent or replaced: nothing left to do on them. */
const DONE = ['approved', 'superseded'];

const period = (f: FileRow) => `${shortDate(f.periodStart)} to ${shortDate(f.periodEnd)}`;

/** The donut slices: rows by status, with the status words and tone. */
export function statusSlices<T>(rows: readonly T[], status: (r: T) => string, of: StatusOf): DonutSlice[] {
  return byStatus(rows, status).map((s) => ({
    key: s.key,
    label: of(s.key).label,
    count: s.count,
    tone: of(s.key).tone,
  }));
}

/**
 * Priority alerts over the files: sent back by the approver, over the error threshold (or below
 * the standards) and, for NYTD, past the transmission date. Each opens the first such file.
 */
export function fileListAlerts(
  files: readonly FileRow[],
  base: string,
  now: number,
  standard: { title: string },
): PriorityAlert[] {
  const open = files.filter((f) => !DONE.includes(f.status));
  const returned = open.filter((f) => f.status === 'returned');
  const below = open.filter((f) => !f.meetsStandard);
  const late = open.filter((f) => f.dueOn && dueWords(f.dueOn, now)?.tone === 'danger');
  const alert = (key: string, title: string, rows: readonly FileRow[], what: string): PriorityAlert[] =>
    rows.length
      ? [{ key, title, detail: `${plural(rows.length, 'file')} ${what}.`, link: [base, rows[0]!.id] }]
      : [];
  return [
    ...alert('late', 'Transmission past due', late, 'not approved by the due date'),
    ...alert('returned', 'Sent back by the approver', returned, 'to correct and send again'),
    ...alert('below', standard.title, below, 'to correct before sending'),
  ];
}

/** Recent activity: the three files generated last. */
export function fileRecent(files: readonly FileRow[], base: string, of: StatusOf): RecentItem[] {
  return [...files]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3)
    .map((f) => ({
      key: f.id,
      title: period(f),
      link: [base, f.id],
      detail: `${of(f.status).label} · generated ${shortDate(f.createdAt)}`,
    }));
}

/** NYTD: the files still to send, with their due date (the queue's rows), soonest first. */
export function filesToSend(files: readonly FileRow[]): FileRow[] {
  return files
    .filter((f) => f.dueOn && !DONE.includes(f.status))
    .sort((a, b) => (a.dueOn ?? '').localeCompare(b.dueOn ?? ''));
}

/** The queue groups: Overdue (past the due date) and Coming up. */
export function dueGroups(now: number): QueueGroup<FileRow>[] {
  const late = (f: FileRow) => dueWords(f.dueOn, now)?.tone === 'danger';
  return [
    { key: 'overdue', label: 'Overdue', tone: 'danger', icon: 'error', match: late },
    { key: 'coming', label: 'Coming up', tone: 'info', icon: 'event', match: (f) => !late(f) },
  ];
}

/** How a file to send reads in the queue: its period, status and due pill. */
export function fileQueueView(base: string, of: StatusOf, now: number): (f: FileRow) => QueueRowView {
  return (f) => {
    const due = dueWords(f.dueOn, now);
    return {
      key: f.id,
      title: `Report period ${period(f)}`,
      detail: `Due ${shortDate(f.dueOn ?? '')} · ${f.meetsStandard ? 'Meets the standards' : 'Does not meet the standards yet'}`,
      pills: [{ label: of(f.status).label, tone: of(f.status).tone }, ...(due ? [due] : [])],
      open: { label: 'Open', link: [base, f.id], name: `the file for ${period(f)}` },
    };
  };
}

/** A QA review assigned to the user, as the QA list returns it. */
export interface MyReview {
  readonly id: string;
  readonly caseNumber: string;
  readonly cycleName: string;
  readonly status: string;
  readonly assignedAt: string | null;
}

const REVIEW_BASE = '/app/reporting/qa/reviews';

/** QA priority alerts over my reviews: returned to me, and assigned and not yet submitted. */
export function qaAlerts(mine: readonly MyReview[]): PriorityAlert[] {
  const returned = mine.filter((r) => r.status === 'returned');
  const todo = mine.filter((r) => r.status === 'assigned');
  return [
    ...(returned.length
      ? [
          {
            key: 'returned',
            title: 'Reviews returned to you',
            detail: `${plural(returned.length, 'review')} to change and submit again.`,
            link: [REVIEW_BASE, returned[0]!.id],
          },
        ]
      : []),
    ...(todo.length
      ? [
          {
            key: 'todo',
            title: 'Reviews to complete',
            detail: `${plural(todo.length, 'review')} assigned to you not yet submitted.`,
            link: [REVIEW_BASE, todo[0]!.id],
          },
        ]
      : []),
  ];
}

/**
 * Recent activity: the three reviews assigned to me last. No link: the My reviews grid beside it
 * opens each review (one link per review keeps the case number links unique).
 */
export function qaRecent(mine: readonly MyReview[], of: StatusOf): RecentItem[] {
  return [...mine]
    .filter((r) => r.assignedAt)
    .sort((a, b) => (b.assignedAt ?? '').localeCompare(a.assignedAt ?? ''))
    .slice(0, 3)
    .map((r) => ({
      key: r.id,
      title: r.caseNumber,
      detail: `${r.cycleName} · ${of(r.status).label} · assigned ${shortDate(r.assignedAt)}`,
    }));
}
