import { groupItems, type IconName, type SectionMarks, type SectionMenuGroup } from '@ccwis/design/menu';
import type { CaseView } from '../../core/api/cps-types';
import { type CaseTab, caseTabs } from './case-tabs';

/**
 * Increment 200 (product owner's standing rules, 2026-11-04): the CPS case's section menu, grouped,
 * with an icon per section and status marks from the case view the page has already loaded.
 */
export const CASE_ICONS: Readonly<Record<CaseTab, IconName>> = {
  'intake-summary': 'info',
  household: 'people',
  contacts: 'connect_without_contact',
  screening: 'filter_alt',
  allegations: 'report',
  findings: 'flag',
  summary: 'list',
  assignments: 'support_agent',
  assessments: 'assessment',
  removal: 'hotel',
  court: 'location_city',
  services: 'support',
  documents: 'file_present',
  completion: 'verified',
  requests: 'verified_user',
  appeal: 'forum',
  history: 'history',
};

/** The groups in order (product owner, 2026-11-04). */
export const CASE_GROUPS = ['Overview', 'Investigation', 'Actions', 'Close'] as const;

/**
 * Each section's group, in the order the product owner listed them. The case summary form
 * (e.g. "AR summary" or a closure checklist, not in the owner's list) goes with the findings it
 * stands in for on the assessment pathway.
 */
const GROUP_OF: Readonly<Record<CaseTab, (typeof CASE_GROUPS)[number]>> = {
  'intake-summary': 'Overview',
  household: 'Overview',
  contacts: 'Investigation',
  screening: 'Investigation',
  allegations: 'Investigation',
  findings: 'Investigation',
  summary: 'Investigation',
  assignments: 'Investigation',
  assessments: 'Investigation',
  removal: 'Actions',
  court: 'Actions',
  services: 'Actions',
  documents: 'Actions',
  completion: 'Close',
  requests: 'Close',
  appeal: 'Close',
  history: 'Close',
};

/** The owner lists Services before Documents in Actions; every other section keeps its order. */
const ORDER: readonly CaseTab[] = [
  'intake-summary',
  'household',
  'contacts',
  'screening',
  'allegations',
  'findings',
  'summary',
  'assignments',
  'assessments',
  'removal',
  'court',
  'services',
  'documents',
  'completion',
  'requests',
  'appeal',
  'history',
];

const CLOSED = ['completed', 'expunged', 'cancelled', 'appeal-decided'];

/** Timers whose section is clear: the face-to-face is a contact, the case closure is completion. */
const TIMER_SECTION: Readonly<Record<string, CaseTab>> = {
  'face-to-face': 'contacts',
  'case-closure': 'completion',
};

/** CW-ASMT-013: assessment statuses that need nothing more from the worker or the supervisor. */
const FINISHED = ['approved', 'completed'];

/**
 * Status marks from the loaded case view only; sections without real data get none.
 * CW-ASMT-013 (client): a completed section shows its tick: everyone in the household confirmed,
 * a contact recorded with the face-to-face response met, the allegations recorded, the
 * assessments all approved or completed, besides the findings, the completion and the appeal.
 */
export function caseMarks(c: CaseView): Partial<Record<CaseTab, SectionMarks>> {
  const overdue = new Set(
    CLOSED.includes(c.status) ? [] : c.timers.filter((t) => t.overdue).map((t) => TIMER_SECTION[t.key]),
  );
  const found = c.allegations.length > 0 && c.allegations.every((a) => a.finding);
  const pending = c.requests.filter((r) => r.status === 'submitted').length;
  const marks: Partial<Record<CaseTab, SectionMarks>> = {
    household: {
      count: c.participants.length,
      countOf: ['person', 'people'],
      ...(c.participants.length && c.participants.every((p) => p.confirmedAt) ? { done: true } : {}),
    },
    contacts: {
      count: c.contacts.length,
      countOf: ['contact', 'contacts'],
      ...(c.contacts.length && !c.timers.some((t) => t.key === 'face-to-face') ? { done: true } : {}),
    },
    allegations: {
      count: c.allegations.length,
      countOf: ['allegation', 'allegations'],
      ...(c.allegations.length ? { done: true } : {}),
    },
    findings: { done: found },
    assessments: {
      count: c.assessments.length,
      countOf: ['assessment', 'assessments'],
      ...(c.assessments.length && c.assessments.every((a) => FINISHED.includes(a.status))
        ? { done: true }
        : {}),
    },
    completion: { done: Boolean(c.completedAt) },
    ...(pending ? { requests: { count: pending, countOf: ['pending request', 'pending requests'] } } : {}),
    ...(c.appeal ? { appeal: { done: Boolean(c.appeal.decision) } } : {}),
  };
  for (const key of overdue) if (key) marks[key] = { ...marks[key], overdue: true };
  return marks;
}

/** The case's sections (as the workflow shows them), grouped, with icons and marks. */
export function caseMenu(c: CaseView | null): SectionMenuGroup[] {
  const marks = c ? caseMarks(c) : {};
  const tabs = caseTabs(c).sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const items = tabs.map(([id, label]) => ({
    id,
    label,
    icon: CASE_ICONS[id],
    ...(marks[id] ? { marks: marks[id] } : {}),
  }));
  return groupItems(items, (id) => GROUP_OF[id as CaseTab], CASE_GROUPS, 'Close');
}
