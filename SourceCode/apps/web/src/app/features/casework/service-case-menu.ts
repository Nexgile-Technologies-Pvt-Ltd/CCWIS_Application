import { groupItems, type IconName, type SectionMarks, type SectionMenuGroup } from '@ccwis/design/menu';
import type { ServiceCaseView } from '../../core/api/casework-types';
import type { CaseTab } from './service-case-tabs';

/**
 * Increment 200 (product owner's standing rules, 2026-11-04): the service case's section menu,
 * grouped, with an icon per section and status marks from the case view already loaded. The
 * sections, their names and the rules that show them (case type, permission, removal) are
 * unchanged (`shownCaseTabs`).
 */
export const SERVICE_CASE_ICONS: Readonly<Record<CaseTab, IconName>> = {
  overview: 'grid_view',
  relationships: 'groups',
  contacts: 'connect_without_contact',
  sdm: 'filter_alt',
  plan: 'list',
  agreement: 'thumb_up_alt',
  services: 'support',
  assessments: 'assessment',
  purchases: 'shopping_basket',
  'safe-care': 'clean_hands',
  removal: 'hotel',
  permanency: 'favorite',
  'social-history': 'local_library',
  adoption: 'group_add',
  guardianship: 'shield',
  payments: 'account_balance',
  'agreement-documents': 'folder',
  expenses: 'store',
  court: 'location_city',
  icwa: 'public',
  icpc: 'flight',
  credit: 'credit_card',
  signatures: 'file_present',
  closure: 'verified',
  history: 'history',
  'case-plan': 'topic',
};

export const SERVICE_CASE_GROUPS = [
  'Overview',
  'Family and assessment',
  'Services and placement',
  'Court and permanency',
  'Close',
] as const;

const GROUP_OF: Readonly<Record<CaseTab, (typeof SERVICE_CASE_GROUPS)[number]>> = {
  overview: 'Overview',
  contacts: 'Overview',
  relationships: 'Family and assessment',
  sdm: 'Family and assessment',
  assessments: 'Family and assessment',
  'social-history': 'Family and assessment',
  plan: 'Services and placement',
  agreement: 'Services and placement',
  services: 'Services and placement',
  purchases: 'Services and placement',
  'safe-care': 'Services and placement',
  removal: 'Services and placement',
  expenses: 'Services and placement',
  icpc: 'Services and placement',
  credit: 'Services and placement',
  signatures: 'Services and placement',
  permanency: 'Court and permanency',
  adoption: 'Court and permanency',
  guardianship: 'Court and permanency',
  payments: 'Court and permanency',
  'agreement-documents': 'Court and permanency',
  court: 'Court and permanency',
  icwa: 'Court and permanency',
  closure: 'Close',
  history: 'Close',
  'case-plan': 'Court and permanency',
};

/** Timers whose section is clear (the plan, the credit report review, the response, the closure). */
const TIMER_SECTION: Readonly<Record<string, CaseTab>> = {
  'case-plan-due': 'plan',
  'credit-report-review-due': 'credit',
  response: 'contacts',
  'case-closure': 'closure',
};

/** CW-ASMT-013: assessment statuses that need nothing more from the worker or the supervisor. */
const FINISHED = ['approved', 'completed'];

/** CW-ASMT-013: a closure check the agency applies (one switched off reads "Not required"). */
function checkMet(c: ServiceCaseView, key: string): boolean | undefined {
  const check = c.closureChecks?.find((x) => x.key === key);
  return check && check.detail !== 'Not required' ? check.met : undefined;
}

/**
 * Status marks from the loaded case view only; sections without real data get none.
 * CW-ASMT-013 (client): a completed section shows its tick: everyone on the case confirmed
 * (Overview), every child related to a parent or caregiver (Relationships), the assessments all
 * approved or completed with none due, the Plan of Safe Care approved, besides the service plan,
 * the signed agreement and the closure.
 */
export function serviceCaseMarks(c: ServiceCaseView): Partial<Record<CaseTab, SectionMarks>> {
  const overdue = c.closedAt ? [] : c.timers.filter((t) => t.overdue).map((t) => TIMER_SECTION[t.key]);
  const pending = c.decisions?.filter((d) => d.status === 'pending').length;
  const marks: Partial<Record<CaseTab, SectionMarks>> = {
    overview: {
      count: c.members.length,
      countOf: ['person', 'people'],
      ...(c.members.length && c.members.every((m) => m.confirmedAt) ? { done: true } : {}),
    },
    ...(checkMet(c, 'relationships-recorded') ? { relationships: { done: true } } : {}),
    ...(assessmentsDone(c.assessments) ? { assessments: { done: true } } : {}),
    ...(c.safeCarePlan && checkMet(c, 'safe-care-plan-approved') ? { 'safe-care': { done: true } } : {}),
    ...(c.plan?.status === 'approved' ? { plan: { done: true } } : {}),
    ...(c.agreement?.signatureObtained ? { agreement: { done: true } } : {}),
    ...(c.serviceLogs
      ? { services: { count: c.serviceLogs.length, countOf: ['log entry', 'log entries'] } }
      : {}),
    removal: { count: c.removals.length, countOf: ['removal', 'removals'] },
    ...(c.closedAt ? { closure: { done: true } } : {}),
    ...(pending ? { history: { count: pending, countOf: ['pending approval', 'pending approvals'] } } : {}),
  };
  for (const key of overdue) if (key) marks[key] = { ...marks[key], overdue: true };
  return marks;
}

/** CW-ASMT-013: at least one assessment, all approved or completed, and none due. */
function assessmentsDone(a: ServiceCaseView['assessments']): boolean {
  return !!a?.items.length && a.items.every((i) => FINISHED.includes(i.status)) && !a.due?.length;
}

/** The shown sections, grouped, with icons and marks; within a group they keep their order. */
export function serviceCaseMenu(
  c: ServiceCaseView | null,
  tabs: readonly [CaseTab, string][],
): SectionMenuGroup[] {
  const marks = c ? serviceCaseMarks(c) : {};
  const items = tabs.map(([id, label]) => ({
    id,
    label,
    icon: SERVICE_CASE_ICONS[id],
    ...(marks[id] ? { marks: marks[id] } : {}),
  }));
  return groupItems(items, (id) => GROUP_OF[id as CaseTab], SERVICE_CASE_GROUPS, 'Close');
}
