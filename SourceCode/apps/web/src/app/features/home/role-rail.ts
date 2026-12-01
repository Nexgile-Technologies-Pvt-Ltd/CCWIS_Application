import { type PriorityAlert, type RecentItem, shortDate, shortDateTime } from '@ccwis/design/angular';
import { statusOf } from '../../shared/labels';
import { caseloadFigures } from './home-figures';
import {
  exceptions,
  icpcToReview,
  iveOpen,
  openAppeals,
  overStandard,
  plural,
  type RoleData,
  runsTo,
} from './role-tiles';

/**
 * Increment 252 (look rollout, home dashboards): the right rail's Priority alerts and Recent items
 * of each role's Workspace, from the same data as its tiles. An alert shows only when its count is
 * above zero and its list was read; the kit hides the card when there are none.
 */

/** Status words the shared labels do not have (the role pages' own wording). */
const MORE_STATUS: Readonly<Record<string, string>> = {
  'in-progress': 'In progress',
  'under-review': 'With the compact administrator',
  sent: 'Sent to the receiving state',
  denied: 'Placement denied',
  exception: 'Exception',
  validated: 'Validated',
  pending: 'Pending',
};
export const statusWords = (s: string): string => MORE_STATUS[s] ?? statusOf(s).label;

const by =
  <T>(key: (r: T) => string) =>
  (a: T, b: T) =>
    key(b).localeCompare(key(a));

export function roleAlerts(d: RoleData, now: number): PriorityAlert[] {
  const out: PriorityAlert[] = [];
  const add = (key: string, n: number, title: string, detail: string, link: string, fragment?: string) => {
    if (n > 0) out.push({ key, title, detail, link, ...(fragment ? { fragment } : {}) });
  };
  const x = d.extras;
  const approvals = d.approvals?.filter((a) => !a.ownSubmission) ?? [];
  const lateApprovals = approvals.filter((a) => a.dueAt && Date.parse(a.dueAt) < now).length;
  add(
    'approvals-late',
    lateApprovals,
    'Decisions past due',
    `${plural(lateApprovals, 'decision is', 'decisions are')} past due.`,
    '/app/work/approvals',
  );
  switch (d.role) {
    case 'supervisor': {
      const late = d.canScreen
        ? d.pendingReports.filter((r) => r.decisionDueAt && Date.parse(r.decisionDueAt) < now).length
        : 0;
      add(
        'screening-late',
        late,
        'Screening decisions past due',
        `${plural(late, 'report has', 'reports have')} passed the decision time.`,
        '/app/intake',
      );
      break;
    }
    case 'director': {
      const over = x.workers ? overStandard(x.workers).length : 0;
      add(
        'over-standard',
        over,
        'Over the caseload standard',
        `${plural(over, 'person is', 'people are')} over the standard.`,
        '/app/work/workload',
      );
      break;
    }
    case 'caseworker':
    case 'service': {
      const f = caseloadFigures(d.cases, d.serviceCases, now);
      add(
        'next-step',
        f.nextStepOverdue,
        'Next step past due',
        `${plural(f.nextStepOverdue, 'case has', 'cases have')} a next step past due.`,
        d.role === 'caseworker' ? '/app/investigation' : '/app/casework',
      );
      add(
        'to-accept',
        f.notAccepted,
        'Cases to accept',
        `${plural(f.notAccepted, 'case is', 'cases are')} assigned to you and not yet accepted.`,
        '/app/investigation',
      );
      break;
    }
    case 'ive': {
      const returned = x.iveMine?.filter((r) => r.status === 'returned').length ?? 0;
      add(
        'ive-returned',
        returned,
        'Returned for changes',
        `${plural(returned, 'determination was', 'determinations were')} returned to you.`,
        '/app/eligibility',
      );
      const unassigned = x.iveUnassigned?.length ?? 0;
      add(
        'ive-unassigned',
        unassigned,
        'Determinations to assign',
        `${plural(unassigned, 'determination has', 'determinations have')} no specialist.`,
        '/app/eligibility',
      );
      break;
    }
    case 'finance': {
      const returned = x.runs ? runsTo(x.runs, 'returned').length : 0;
      add(
        'runs-returned',
        returned,
        'Payment runs returned',
        `${plural(returned, 'run was', 'runs were')} returned for changes.`,
        '/app/finance',
      );
      const ex = x.validations ? exceptions(x.validations).length : 0;
      add(
        'exceptions',
        ex,
        'Validation exceptions',
        `${plural(ex, 'placement month needs', 'placement months need')} a look this month.`,
        '/app/finance',
      );
      break;
    }
    case 'qa': {
      const returned = x.qaMine?.filter((r) => r.status === 'returned').length ?? 0;
      add(
        'qa-returned',
        returned,
        'Reviews returned to you',
        `${plural(returned, 'review was', 'reviews were')} returned for changes.`,
        '/app/reporting/qa',
      );
      break;
    }
    case 'state': {
      const n = x.icpc ? icpcToReview(x.icpc).length : 0;
      add(
        'icpc-review',
        n,
        'ICPC requests to review',
        `${plural(n, 'request waits', 'requests wait')} for the compact administrator.`,
        '/app/icpc',
      );
      break;
    }
    case 'appeal': {
      const due = x.retention?.filter((r) => r.state === 'due').length ?? 0;
      add(
        'retention-due',
        due,
        'Records past retention',
        `${plural(due, 'closed record is', 'closed records are')} past the retention date.`,
        '/app/investigation',
      );
      break;
    }
  }
  const overdue = d.queue.counts.overdue;
  add(
    'overdue',
    overdue,
    'Overdue work',
    `${plural(overdue, 'item is', 'items are')} past due.`,
    '/app/home',
    'next-up',
  );
  return out;
}

/** The rail's recent list: its heading, the "all" link and up to three items. */
export interface RecentCard {
  readonly heading: string;
  readonly allLabel: string;
  readonly allLink: string;
  readonly empty: string;
  readonly items: readonly RecentItem[];
}

const TOP = 3;

export function roleRecent(d: RoleData): RecentCard | null {
  const x = d.extras;
  switch (d.role) {
    // The supervisor's rail keeps Team cases and My service cases (home-panels).
    case 'supervisor':
      return null;
    case 'director':
      return d.approvals
        ? {
            heading: 'Recent approvals',
            allLabel: 'Approval queue',
            allLink: '/app/work/approvals',
            empty: 'No decisions are waiting.',
            items: d.approvals
              .filter((a) => !a.ownSubmission)
              .sort(by((a) => a.submittedAt))
              .slice(0, TOP)
              .map((a) => ({
                key: a.id,
                title: a.title,
                link: a.link,
                detail: `Submitted ${shortDateTime(a.submittedAt)}`,
              })),
          }
        : null;
    case 'caseworker':
    case 'service': {
      const items = [
        ...d.cases.map((c) => ({
          at: c.startedAt,
          key: c.id,
          title: c.caseNumber,
          link: ['/app/investigation/cases', c.id],
          detail: `${statusOf(c.status).label} • Started ${shortDate(c.startedAt)}`,
        })),
        ...d.serviceCases.map((c) => ({
          at: c.openedAt,
          key: c.id,
          title: c.caseNumber,
          link: ['/app/casework/cases', c.id],
          detail: `${statusOf(c.status).label} • Opened ${shortDate(c.openedAt)}`,
        })),
      ]
        .sort(by((r) => r.at))
        .slice(0, TOP)
        .map(({ at: _at, ...item }) => item);
      return {
        heading: 'Recent cases',
        allLabel: d.role === 'caseworker' ? 'All cases' : 'All service cases',
        allLink: d.role === 'caseworker' ? '/app/investigation' : '/app/casework',
        empty: 'No open cases.',
        items,
      };
    }
    case 'ive': {
      const rows = (d.iveSupervisor ? x.iveUnassigned : x.iveMine) ?? null;
      return rows
        ? {
            heading: 'Recent determinations',
            allLabel: 'All determinations',
            allLink: '/app/eligibility',
            empty: 'No determinations here.',
            items: [...(d.iveSupervisor ? rows : iveOpen(rows))]
              .sort(by((r) => r.createdAt))
              .slice(0, TOP)
              .map((r) => ({
                key: r.id,
                title: r.caseNumber,
                link: ['/app/eligibility/determinations', r.id],
                detail: `${statusWords(r.status)} • Created ${shortDate(r.createdAt)}`,
              })),
          }
        : null;
    }
    case 'finance':
      return x.runs
        ? {
            heading: 'Recent payment runs',
            allLabel: 'All payment runs',
            allLink: '/app/finance',
            empty: 'No payment runs yet.',
            items: [...x.runs]
              .sort(by((r) => r.createdAt))
              .slice(0, TOP)
              .map((r) => ({
                key: r.id,
                title: `Run for ${r.periodMonth.slice(0, 7)}`,
                link: ['/app/finance/runs', r.id],
                detail: `${statusWords(r.status)} • ${plural(r.paymentCount, 'payment', 'payments')}`,
              })),
          }
        : null;
    case 'qa':
      return x.qaMine
        ? {
            heading: 'My reviews',
            allLabel: 'QA reviews',
            allLink: '/app/reporting/qa',
            empty: 'No reviews assigned to you.',
            items: [...x.qaMine]
              .sort(by((r) => r.assignedAt ?? ''))
              .slice(0, TOP)
              .map((r) => ({
                key: r.id,
                title: r.caseNumber,
                link: ['/app/reporting/qa/reviews', r.id],
                detail: `${r.cycleName} • ${statusWords(r.status)}`,
              })),
          }
        : null;
    case 'state':
      return x.icpc
        ? {
            heading: 'Recent ICPC requests',
            allLabel: 'All requests',
            allLink: '/app/icpc',
            empty: 'No requests yet.',
            items: [...x.icpc]
              .sort(by((r) => r.sentAt ?? ''))
              .slice(0, TOP)
              .map((r) => ({
                key: r.id,
                title: r.requestNumber,
                link: '/app/icpc',
                detail: `${statusWords(r.status)} • ${r.receivingState}`,
              })),
          }
        : null;
    case 'appeal':
      return x.appeals
        ? {
            heading: 'My appeals',
            allLabel: 'All appeals',
            allLink: '/app/investigation',
            empty: 'No appeals yet.',
            items: [...openAppeals(x.appeals), ...x.appeals.filter((c) => c.status !== 'appeal')]
              .slice(0, TOP)
              .map((c) => ({
                key: c.id,
                title: c.caseNumber,
                link: ['/app/investigation/cases', c.id],
                detail: statusOf(c.status).label,
              })),
          }
        : null;
    default:
      return {
        heading: 'Recently completed',
        allLabel: '',
        allLink: '',
        empty: 'Nothing completed recently.',
        items: d.queue.groups.done.slice(0, TOP).map((i) => ({
          key: i.id,
          title: i.title,
          link: i.link,
          detail: i.detail,
        })),
      };
  }
}
