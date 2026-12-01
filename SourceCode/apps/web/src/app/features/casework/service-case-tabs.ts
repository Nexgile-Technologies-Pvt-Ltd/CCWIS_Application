import type { Router } from '@angular/router';
/** The service case tabs, in order (split from the page, increment 104); the case type shows a subset. */
export type CaseTab =
  | 'overview'
  | 'relationships'
  | 'contacts'
  | 'sdm'
  | 'plan'
  | 'agreement'
  | 'services'
  | 'assessments'
  | 'purchases'
  | 'safe-care'
  | 'removal'
  | 'permanency'
  | 'social-history'
  | 'adoption'
  | 'guardianship'
  // Increment 273 (ADP4-39): the guardianship and adoption subsidy payments.
  | 'payments'
  // Increment 284 (ADP4-38): the adoption case's subsidy agreement and its records.
  | 'agreement-documents'
  | 'expenses'
  | 'court'
  | 'icwa'
  | 'icpc'
  | 'credit'
  | 'signatures'
  | 'closure'
  | 'history'
  // Increment 239 (OOH-45): the case plan of a child in out-of-home care.
  | 'case-plan';

export const CASE_TABS: [CaseTab, string][] = [
  ['overview', 'Overview'],
  ['relationships', 'Relationships'],
  ['contacts', 'Contacts'],
  // Increment 183 (ROH-25): the CJAMS case SDM (the intake's, read-only) and Social History tabs.
  ['sdm', 'SDM'],
  ['plan', 'Service plan'],
  ['agreement', 'Service agreement'],
  ['services', 'Service log'],
  ['assessments', 'Assessments'],
  ['purchases', 'Purchases'],
  ['safe-care', 'Plan of Safe Care'],
  ['removal', 'Removal and placement'],
  ['permanency', 'Permanency'],
  ['social-history', 'Social history'],
  ['adoption', 'Adoption'],
  ['guardianship', 'Guardianship'],
  ['payments', 'Payments'],
  ['agreement-documents', 'Agreement documents'],
  ['expenses', 'Provider expenses'],
  ['court', 'Court'],
  ['icwa', 'ICWA'],
  ['icpc', 'Interstate (ICPC)'],
  ['credit', 'Credit checks'],
  ['signatures', 'Documents and signatures'],
  ['closure', 'Closure'],
  // Increment 127: decisions, assignments and the timeline, full width.
  ['history', 'History'],
  // Increment 239 (OOH-45, OOH-46): grouped under Court and permanency by the menu.
  ['case-plan', 'Case plan'],
];

/** What the tab list needs from the case. */
export interface TabCase {
  readonly tabs?: readonly string[] | undefined;
  readonly safeCarePlan?: boolean | undefined;
  readonly reportId: string | null;
  readonly removals: readonly unknown[];
}

/** The read permission a tab needs (the tab is hidden without it). */
const TAB_PERMISSION: Partial<Record<CaseTab, string>> = {
  payments: 'finance.agreement.read',
  'agreement-documents': 'finance.agreement.read',
  purchases: 'finance.pa.read',
  icpc: 'icpc.request.read',
  court: 'court.record.read',
  icwa: 'icwa.record.read',
  signatures: 'esign.envelope.read',
  credit: 'casework.credit-check.read',
  expenses: 'finance.ancillary.read',
};
/** Tabs shown only once a child has been removed. */
const AFTER_REMOVAL = new Set<CaseTab>(['adoption', 'guardianship', 'credit', 'expenses']);
/** Increment 183 (ROH-25): tabs shown only where the case type names them. */
const CONFIGURED_ONLY = new Set<CaseTab>(['sdm', 'social-history']);
/**
 * Increment 239 (OOH-45): a tab listed wherever the case type lists another one, shown only once a
 * child has been removed (the case plan follows Removal and placement; case types need no change).
 */
const FOLLOWS: Partial<Record<CaseTab, CaseTab>> = { 'case-plan': 'removal' };
/**
 * Demo validation of video 15 (OOH-37, B11): a configured-only tab that is also shown, like a
 * FOLLOWS tab, once a child has been removed from a case whose type lists the other tab. The social
 * history ("what happened to necessitate placement", one per child) belongs to every case with a
 * removal, whatever its type; the ROH case types keep it from the start.
 */
const ALSO_FOLLOWS: Partial<Record<CaseTab, CaseTab>> = { 'social-history': 'removal' };
/**
 * Increment 273 (ADP4-39): a tab listed wherever the case type lists it or one of the others, removal
 * or not (the adoption case has no removal): the subsidy Payments tab goes with the Guardianship and
 * Adoption tabs and, increment 284, with Agreement documents (the adoption case, which also lists it
 * itself, increment 285).
 */
const LISTED_WITH: Partial<Record<CaseTab, readonly CaseTab[]>> = {
  payments: ['guardianship', 'adoption', 'agreement-documents'],
};
/**
 * Increment 285 (ADR-014): retired tab keys a case type configured earlier may still list (an
 * agency's own version is never replaced, ADR-011), and the tab that took their place.
 */
const RETIRED_TABS: Readonly<Record<string, CaseTab>> = { assistance: 'payments' };

/**
 * The tabs the case type configures (Q19-2), in order: Overview and History always; the rest as the
 * case type lists them (without a list, every tab but the opt-in ones and, unless the case type keeps
 * a Plan of Safe Care, safe-care), subject to the read permission and, for some, a removal; the SDM
 * tab needs the case's intake.
 */
export function shownCaseTabs(c: TabCase | null, can: (permission: string) => boolean): [CaseTab, string][] {
  const configured = c?.tabs;
  const follows = (other: CaseTab | undefined): boolean =>
    Boolean(other) && listed(other!) && Boolean(c?.removals.length);
  const named = (key: CaseTab): boolean =>
    Boolean(configured?.some((k) => k === key || RETIRED_TABS[k] === key));
  const listed = (key: CaseTab): boolean =>
    LISTED_WITH[key]
      ? named(key) || LISTED_WITH[key].some((other) => listed(other))
      : FOLLOWS[key]
        ? follows(FOLLOWS[key])
        : follows(ALSO_FOLLOWS[key]) ||
          (configured
            ? configured.includes(key)
            : !CONFIGURED_ONLY.has(key) && (key !== 'safe-care' || Boolean(c?.safeCarePlan)));
  const shown = (key: CaseTab) =>
    key === 'overview' ||
    key === 'history' ||
    (listed(key) &&
      (key !== 'sdm' || Boolean(c?.reportId)) &&
      (!AFTER_REMOVAL.has(key) || Boolean(c?.removals.length)) &&
      (!TAB_PERMISSION[key] || can(TAB_PERMISSION[key])));
  return CASE_TABS.filter(([key]) => shown(key));
}

/** Increment 284: a section picked by hand; the address forgets `?tab=` and `?sub=` so a link to them opens them again. */
export function forgetTabAddress(router: Router): void {
  void router.navigate([], {
    queryParams: { tab: null, sub: null },
    queryParamsHandling: 'merge',
    replaceUrl: true,
  });
}

/**
 * Ready to close? (client report 2026-11-17: its links did nothing): the section where each closure
 * check is met. Keys come from the casework API (service-case-closure-checks); an unknown key or a
 * section this case does not show opens nothing.
 */
const CLOSURE_CHECK_TAB: Readonly<Record<string, CaseTab>> = {
  'plan-approved': 'plan',
  'no-plan-pending': 'plan',
  'no-child-in-care': 'removal',
  'safe-care-plan-approved': 'safe-care',
  'closure-recorded': 'closure',
  'no-open-custody': 'court',
  'assessments-decided': 'assessments',
  'persons-confirmed': 'overview',
  'service-logs-complete': 'services',
  'relationships-recorded': 'relationships',
};
export function closureCheckTab(key: string, available: readonly CaseTab[]): CaseTab | null {
  const to = CLOSURE_CHECK_TAB[key];
  return to && available.includes(to) ? to : null;
}
