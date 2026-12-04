import { describe, expect, it } from 'vitest';
import {
  activeGroupId,
  activeItemLink,
  NAV_GROUPS,
  navCollapsed,
  QUICK_ACTIONS,
  splitLink,
  visibleGroups,
  visibleQuickActions,
} from './main-nav';

/** The fifteen destinations of the flat bar before increment 195, with their permission and level. */
const BEFORE_195 = [
  ['Workspace', '/app/home', 'workflow.queue.read', 'read'],
  // Increment 224: the Intake destination is the report list (named Intake when it is alone).
  ['Report list', '/app/intake', 'intake.report.read', 'read'],
  ['Search', '/app/search', 'search.global.read', 'read'],
  ['CPS cases', '/app/investigation', 'investigation.case.read', 'read'],
  ['Service cases', '/app/casework', 'casework.case.read', 'read'],
  ['IV-E eligibility', '/app/eligibility', 'eligibility.ive.read', 'read'],
  ['Payments', '/app/finance', 'finance.validation.read', 'read'],
  ['AFCARS', '/app/reporting/afcars', 'reporting.afcars.read', 'read'],
  ['NYTD', '/app/reporting/nytd', 'reporting.nytd.read', 'read'],
  ['ICPC', '/app/icpc', 'icpc.request.read', 'read'],
  ['Credit checks', '/app/credit-checks', 'casework.credit-check.batch', 'use'],
  ['QA reviews', '/app/reporting/qa', 'reporting.qa-review.read', 'read'],
  ['Approvals', '/app/work/approvals', 'workflow.approval.decide', 'use'],
  ['Workload', '/app/work/workload', 'workflow.workload.read', 'read'],
  ['Administration', '/app/admin', 'config.change-package.read', 'read'],
];

/** Increment 224: the intake pages that already exist, as sub-items, with the report list's permissions. */
const INTAKE_224 = [
  ['My reports', '/app/intake?scope=mine', 'intake.report.use', 'use'],
  ['Waiting for screening', '/app/intake?scope=pending', 'intake.report.decide', 'use'],
  ['Create report', '/app/intake/new', 'intake.report.use', 'use'],
];

/** Mockups 2026-11-06: the My Cases page, for workers on CPS cases or on service cases. */
const MY_CASES_1106 = [['My cases', '/app/my-cases', 'investigation.case.use', 'use']];

/** GAP and adoption release: the adoption case list under Cases. */
const ADOPTION_CASES = [['Adoption cases', '/app/casework/adoption', 'casework.case.read', 'read']];

/** C12 (CCWIS Field): the sync exception queue under Workload, the devices under Administration. */
const MOBILE_C12 = [
  ['Mobile sync exceptions', '/app/work/sync-exceptions', 'workflow.workload.read', 'read'],
  ['Mobile devices', '/app/admin/mobile-devices', 'mobile.device.manage', 'use'],
];

describe('grouped main navigation (increment 195)', () => {
  it('keeps every destination with the same permission and level', () => {
    const flat = NAV_GROUPS.flatMap((g) => g.items.map((i) => [i.label, i.link, i.permission, i.level]));
    expect([...flat].sort()).toEqual(
      [...BEFORE_195, ...INTAKE_224, ...MY_CASES_1106, ...ADOPTION_CASES, ...MOBILE_C12].sort(),
    );
  });

  it('shows My cases to a service worker (casework.case.use) too, and opens Cases by default', () => {
    const groups = visibleGroups((p) => p === 'casework.case.read' || p === 'casework.case.use');
    expect(groups.find((g) => g.id === 'cases')).toMatchObject({
      menu: true,
      openByDefault: true,
      items: [{ label: 'My cases' }, { label: 'Service cases' }, { label: 'Adoption cases' }],
    });
  });

  it('shows a destination only to roles that can use it, and drops empty groups', () => {
    const grants: Record<string, 'read' | 'use'> = {
      'workflow.queue.read': 'read',
      'investigation.case.read': 'read',
      'casework.credit-check.batch': 'read', // read is not enough for Credit checks
    };
    const can = (p: string, l: 'read' | 'use'): boolean =>
      grants[p] === 'use' || (grants[p] === 'read' && l === 'read');
    const groups = visibleGroups(can);
    expect(groups.map((g) => g.id)).toEqual(['workspace', 'cases']);
    expect(groups.find((g) => g.id === 'cases')).toMatchObject({
      menu: false,
      items: [{ label: 'CPS cases' }],
    });
  });

  it('makes a group with two or more destinations a menu', () => {
    const groups = visibleGroups(() => true);
    // C12: Workload and Administration gain the CCWIS Field screens, so they are menus too.
    expect(groups.filter((g) => g.menu).map((g) => g.id)).toEqual([
      'intake',
      'cases',
      'finance',
      'reporting',
      'oversight',
      'admin',
    ]);
  });

  it('marks the group of the current page by the longest matching destination', () => {
    const groups = visibleGroups(() => true);
    expect(activeGroupId('/app/reporting/qa/SYN-1?tab=a', groups)).toBe('reporting');
    expect(activeGroupId('/app/work/workload', groups)).toBe('oversight');
    expect(activeGroupId('/app/finance/vendors', groups)).toBe('finance');
    expect(activeGroupId('/app/home#next-up', groups)).toBe('workspace');
    expect(activeGroupId('/app/intake-other', groups)).toBeNull();
    expect(activeGroupId('/app/persons/SYN-P-1', groups)).toBeNull();
  });
});

describe('expandable groups, one current page and quick actions (increment 224)', () => {
  const all = visibleGroups(() => true);

  it('names a lone report list "Intake" and lists the intake pages for a worker', () => {
    const reader = visibleGroups((p) => p === 'intake.report.read');
    expect(reader).toMatchObject([
      { id: 'intake', menu: false, items: [{ label: 'Intake', link: '/app/intake' }] },
    ]);
    const worker = visibleGroups((p) => p.startsWith('intake.report.') && p !== 'intake.report.decide');
    expect(worker[0]?.items.map((i) => i.label)).toEqual(['My reports', 'Report list', 'Create report']);
  });

  it('marks exactly one destination: a tab of the list only with its query, the list otherwise', () => {
    expect(activeItemLink('/app/intake', all)).toBe('/app/intake');
    expect(activeItemLink('/app/intake?scope=mine', all)).toBe('/app/intake?scope=mine');
    expect(activeItemLink('/app/intake?scope=recent', all)).toBe('/app/intake');
    expect(activeItemLink('/app/intake/new', all)).toBe('/app/intake/new');
    expect(activeItemLink('/app/intake/reports/SYN-R-1?step=people', all)).toBe('/app/intake');
    expect(activeItemLink('/app/home#next-up', all)).toBe('/app/home');
    expect(activeItemLink('/app/persons/SYN-P-1', all)).toBeNull();
    expect(activeGroupId('/app/intake?scope=pending', all)).toBe('intake');
  });

  it('splits a destination into its path and query', () => {
    expect(splitLink('/app/search?type=person')).toEqual({ path: '/app/search', query: { type: 'person' } });
    expect(splitLink('/app/home')).toEqual({ path: '/app/home', query: {} });
  });

  it('offers quick actions only for pages the user may open', () => {
    expect(QUICK_ACTIONS.map((a) => a.label)).toEqual([
      'Create intake report',
      'Search person',
      'Search case',
      'Search reports',
    ]);
    expect(visibleQuickActions((p) => p === 'search.global.read').map((a) => a.label)).toEqual([
      'Search person',
      'Search case',
      'Search reports',
    ]);
    expect(visibleQuickActions(() => false)).toEqual([]);
  });
});

describe('left navigation collapse (increment 199)', () => {
  it('is expanded by default and follows the remembered choice where it does not collapse by itself', () => {
    expect(navCollapsed({ auto: false, override: null, pref: null })).toBe(false);
    expect(navCollapsed({ auto: false, override: null, pref: true })).toBe(true);
    expect(navCollapsed({ auto: false, override: null, pref: false })).toBe(false);
  });

  it('collapses by itself on record pages and tablet widths, whatever the remembered choice', () => {
    expect(navCollapsed({ auto: true, override: null, pref: null })).toBe(true);
    expect(navCollapsed({ auto: true, override: null, pref: false })).toBe(true);
  });

  it('lets the user expand it there for the moment', () => {
    expect(navCollapsed({ auto: true, override: false, pref: null })).toBe(false);
    expect(navCollapsed({ auto: true, override: true, pref: false })).toBe(true);
  });
});
