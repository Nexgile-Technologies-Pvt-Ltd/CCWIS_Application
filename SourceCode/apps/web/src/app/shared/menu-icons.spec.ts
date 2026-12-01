import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, isIconName, marksText, menuItems, type SectionMenuGroup } from '@ccwis/design/menu';
import type { CaseView } from '../core/api/cps-types';
import type { ServiceCaseView } from '../core/api/casework-types';
import { NAV_GROUPS } from '../core/shell/main-nav';
import { caseMenu } from '../features/investigation/case-menu';
import { CASE_TABS, shownCaseTabs } from '../features/casework/service-case-tabs';
import { serviceCaseMenu } from '../features/casework/service-case-menu';
import { PROFILE_SECTIONS, profileMenu } from '../features/person/profile-menu';
import {
  CPS_STEPS,
  EXTRA_TABS,
  intakeMenu,
  RECORD_HISTORY_TAB,
  RELATIONSHIP_TAB,
  REQUEST_STEPS,
  STEP_ICONS,
} from '../features/intake/intake-steps';
import {
  AFCARS_SECTIONS,
  CLIENT_PAYMENT_SECTIONS,
  financeCaseSections,
  IVE_SECTIONS,
  NYTD_SECTIONS,
  PROVIDER_ACCOUNT_TABS,
  PROVIDER_PAYMENT_SECTIONS,
} from './page-menus';

/** The icon ids the app actually serves (angular.json copies this sprite to assets/uswds). */
const SPRITE = readFileSync(
  new URL('../../../node_modules/@uswds/uswds/dist/img/sprite.svg', import.meta.url),
  'utf8',
);
const SPRITE_IDS = [...SPRITE.matchAll(/<symbol[^>]*id="([^"]+)"/g)].map((m) => m[1]);

/** Every item of every group names an icon of the sprite; returns the items that do not. */
function withoutIcon(groups: readonly SectionMenuGroup[]): string[] {
  return menuItems(groups)
    .filter((i) => !isIconName(i.icon) || !SPRITE_IDS.includes(i.icon))
    .map((i) => i.label);
}

/** A CPS case with every optional section switched on (synthetic). */
const FULL_CASE = {
  status: 'open',
  sections: { findings: true, summary: true, appeal: true },
  summary: { formKey: 'syn.summary', label: 'Case summary', answers: null },
  intakeSummary: {},
  participants: [{}, {}, {}],
  contacts: [{}],
  allegations: [{ finding: null }],
  assessments: [],
  requests: [{ status: 'submitted' }],
  appeal: { decision: null },
  completedAt: null,
  timers: [
    { key: 'face-to-face', overdue: true },
    { key: 'case-closure', overdue: false },
  ],
} as unknown as CaseView;

/** A service case whose type lists every tab, with a removal and the intake (synthetic). */
const FULL_SERVICE_CASE = {
  tabs: CASE_TABS.map(([k]) => k),
  reportId: 'SYN-R1',
  removals: [{}],
  members: [{}, {}],
  plan: { status: 'approved' },
  timers: [{ key: 'case-plan-due', overdue: true }],
  closedAt: null,
  decisions: [{ status: 'pending' }],
} as unknown as ServiceCaseView;

describe('every menu item has an icon (standing rule 2026-11-04)', () => {
  it('the icon type lists exactly the sprite the app serves', () => {
    expect([...ICON_NAMES].sort()).toEqual([...SPRITE_IDS].sort());
  });

  it('the check fails for an item without an icon', () => {
    const broken = [{ items: [{ id: 'x', label: 'No icon' }] }] as unknown as SectionMenuGroup[];
    expect(withoutIcon(broken)).toEqual(['No icon']);
  });

  it('the main left navigation: every group and destination', () => {
    const missing = NAV_GROUPS.flatMap((g) => [g, ...g.items])
      .filter((x) => !SPRITE_IDS.includes(x.icon))
      .map((x) => x.label);
    expect(missing).toEqual([]);
  });

  it('the CPS case menu, with every section shown', () => {
    const menu = caseMenu(FULL_CASE);
    expect(menuItems(menu)).toHaveLength(17);
    expect(withoutIcon(menu)).toEqual([]);
  });

  it('the service case menu, with every tab shown', () => {
    const menu = serviceCaseMenu(
      FULL_SERVICE_CASE,
      shownCaseTabs(FULL_SERVICE_CASE, () => true),
    );
    expect(menuItems(menu)).toHaveLength(CASE_TABS.length);
    expect(withoutIcon(menu)).toEqual([]);
  });

  it('the person menu, with every tab shown', () => {
    const menu = profileMenu(PROFILE_SECTIONS, null);
    expect(menuItems(menu)).toHaveLength(PROFILE_SECTIONS.length);
    expect(withoutIcon(menu)).toEqual([]);
  });

  it('the intake steps: every step any purpose shows has its own icon', () => {
    const steps = [
      ...CPS_STEPS,
      ...REQUEST_STEPS,
      ...EXTRA_TABS,
      RELATIONSHIP_TAB,
      RECORD_HISTORY_TAB,
      { key: 'request', label: 'Request details' },
    ];
    expect(steps.filter((s) => !STEP_ICONS[s.key]).map((s) => s.label)).toEqual([]);
    expect(withoutIcon(intakeMenu(steps, [], []))).toEqual([]);
  });

  it('the one-page records and the provider account', () => {
    const lists = [
      IVE_SECTIONS,
      CLIENT_PAYMENT_SECTIONS,
      PROVIDER_PAYMENT_SECTIONS,
      AFCARS_SECTIONS,
      NYTD_SECTIONS,
      financeCaseSections({ hasExpenses: true, hasPurchases: true }),
      PROVIDER_ACCOUNT_TABS.map((t) => ({ id: t.key, label: t.label, icon: t.icon })),
    ];
    for (const items of lists) expect(withoutIcon([{ items }])).toEqual([]);
  });
});

describe('section menu groups and marks (increment 200)', () => {
  it('groups the CPS case as the product owner listed', () => {
    const menu = caseMenu(FULL_CASE);
    expect(menu.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ['Overview', ['Summary', 'Household']],
      [
        'Investigation',
        [
          'Contacts and visits',
          'Screening tool',
          'Maltreatment allegation',
          'Allegations and findings',
          'Case summary',
          'Assignments',
          'Assessments',
        ],
      ],
      ['Actions', ['Child removal', 'Court', 'Services', 'Documents']],
      ['Close', ['Completion', 'Supervisor requests', 'Appeal', 'History']],
    ]);
  });

  it('marks CPS sections from the loaded case only', () => {
    const marks = Object.fromEntries(menuItems(caseMenu(FULL_CASE)).map((i) => [i.id, marksText(i.marks)]));
    expect(marks).toMatchObject({
      household: '3 people.',
      contacts: 'Overdue. 1 contact.',
      allegations: '1 allegation. Complete.',
      findings: '',
      requests: '1 pending request.',
      completion: '',
      documents: '',
    });
  });

  it('CW-ASMT-013: ticks the CPS sections whose work is done', () => {
    const done = {
      ...FULL_CASE,
      participants: [{ confirmedAt: '2026-11-01' }, { confirmedAt: '2026-11-02' }],
      assessments: [{ status: 'approved' }, { status: 'completed' }],
      timers: [],
    } as unknown as CaseView;
    const marks = Object.fromEntries(menuItems(caseMenu(done)).map((i) => [i.id, marksText(i.marks)]));
    expect(marks).toMatchObject({
      household: '2 people. Complete.',
      contacts: '1 contact. Complete.',
      assessments: '2 assessments. Complete.',
    });
    const waiting = { ...done, assessments: [{ status: 'submitted' }] } as unknown as CaseView;
    const item = menuItems(caseMenu(waiting)).find((i) => i.id === 'assessments');
    expect(marksText(item?.marks)).toBe('1 assessment.');
  });

  it('CW-ASMT-013: ticks the service case sections whose work is done', () => {
    const done = {
      ...FULL_SERVICE_CASE,
      members: [{ confirmedAt: '2026-11-01' }],
      closureChecks: [{ key: 'relationships-recorded', met: true, detail: 'Recorded' }],
      assessments: { items: [{ status: 'approved' }], due: [], templates: [] },
    } as unknown as ServiceCaseView;
    const items = menuItems(
      serviceCaseMenu(
        done,
        shownCaseTabs(done, () => true),
      ),
    );
    const mark = (id: string) => marksText(items.find((i) => i.id === id)?.marks);
    expect(mark('overview')).toBe('1 person. Complete.');
    expect(mark('relationships')).toBe('Complete.');
    expect(mark('assessments')).toBe('Complete.');
  });

  it('groups the service case without dropping or renaming a tab', () => {
    const tabs = shownCaseTabs(FULL_SERVICE_CASE, () => true);
    const menu = serviceCaseMenu(FULL_SERVICE_CASE, tabs);
    expect(menu.map((g) => g.label)).toEqual([
      'Overview',
      'Family and assessment',
      'Services and placement',
      'Court and permanency',
      'Close',
    ]);
    expect(
      menuItems(menu)
        .map((i) => i.label)
        .sort(),
    ).toEqual(tabs.map(([, l]) => l).sort());
    const plan = menuItems(menu).find((i) => i.id === 'plan');
    expect(marksText(plan?.marks)).toBe('Overdue. Complete.');
  });

  it('numbers the intake steps with ticks and missing-required marks', () => {
    const menu = intakeMenu(CPS_STEPS, ['received'], [{ key: 'has-allegation', met: false }]);
    expect(menu).toHaveLength(1);
    expect(menu[0]?.label).toBeUndefined();
    const marks = menuItems(menu).map((i) => marksText(i.marks));
    expect(marks).toEqual(['Complete.', '', 'Required information missing.', '', '', '']);
  });
});
