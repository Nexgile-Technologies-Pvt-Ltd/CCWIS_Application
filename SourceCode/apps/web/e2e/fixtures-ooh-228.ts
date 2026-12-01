import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';
import { PROVIDERS, SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { SECOND_CHILD } from './fixtures-ooh-244';

/**
 * Increment 228: synthetic cases for the removal and placement workspace (B4, B6): two children, the
 * 226 child cards and rate categories, a draft removal whose start-date checklist fails, and one
 * whose checklist is complete. Synthetic only (SYN names, made-up ids).
 */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const inCare = SERVICE_CASE_IN_CARE.removals[0]!;

export const CHILD_ONE = PERSONS.child;
export const CHILD_TWO = SECOND_CHILD;

const unsafeCase = {
  recommendation: 'unsafe',
  label: 'Unsafe',
  unsafe: true,
  source: 'case' as const,
  assessmentId: 'syn-sa-1',
  decidedOn: '2026-09-30',
};

/** Avery in care with a placement; Riley not removed. */
export const OOH_228_CASE = {
  ...SERVICE_CASE_IN_CARE,
  members: [...SERVICE_CASE_IN_CARE.members, { personId: CHILD_TWO.id, roles: ['child'], person: CHILD_TWO }],
  removals: [
    {
      ...inCare,
      placements: inCare.placements.map((p) =>
        p.id === 'pl2' ? { ...p, name: 'SYN Kinship Home Aspen', address: '7 SYN Lane, Demo City' } : p,
      ),
    },
  ],
  removalChildren: [
    {
      personId: CHILD_ONE.id,
      child: CHILD_ONE,
      safetyRecommendation: unsafeCase,
      removalDate: inCare.removedAt,
      removal: { id: inCare.id, status: 'in-care', statusLabel: 'In care' },
      inCare: true,
      placement: {
        id: 'pl2',
        status: 'approved',
        statusLabel: 'Approved',
        providerName: 'SYN Kinship Home Aspen',
        startAt: iso(-2),
      },
    },
    {
      personId: CHILD_TWO.id,
      child: CHILD_TWO,
      safetyRecommendation: { ...unsafeCase, source: 'cps' as const, assessmentId: null, decidedOn: null },
      removalDate: null,
      removal: null,
      inCare: false,
      placement: null,
    },
  ],
  placementRateCategories: {
    'regular-foster-care': { category: 'basic', label: 'Basic board rate', period: 'day' },
    'relative-foster-care': { category: 'relative', label: 'Relative board rate', period: 'month' },
  },
};

const checks = (custody: boolean) => [
  { key: 'removal-recorded', label: 'Removal circumstances recorded', met: true, detail: 'Recorded' },
  // Increment 242: the server's v3 wording and order (casework.removal-start-checklist, B4).
  {
    key: 'start-legal-custody',
    label: 'child has an active legal custody record',
    met: custody,
    detail: custody ? 'Recorded in Court' : 'Record legal custody in Court',
  },
  { key: 'start-under-18', label: 'child is not over the age of 18', met: true, detail: 'Age 10 at removal' },
  { key: 'start-citizenship', label: 'Primary citizenship required', met: true, detail: 'Recorded' },
  { key: 'start-birth-date', label: 'birth date on or before removal date', met: true, detail: 'Recorded' },
  {
    key: 'start-checklist',
    label: 'Removal Start Date Checklist complete',
    met: custody,
    detail: '',
    advisory: true,
  },
  { key: 'unsafe-or-reason', label: 'An unsafe safety decision for this child', met: true, detail: 'Unsafe' },
];

const draft = (id: string, child: typeof CHILD_ONE, custody: boolean) => ({
  ...inCare,
  id,
  version: 1,
  status: 'draft',
  statusLabel: 'Draft',
  child,
  childPersonId: child.id,
  courtShelter: null,
  tprTimeline: null,
  shelterHearing: null,
  decisionNote: null,
  decidedBy: null,
  livingArrangements: [],
  placements: [],
  checks: checks(custody),
});

export const DRAFT_BLOCKED_ID = '0199c000-0000-7000-8000-0000000228d1';
export const DRAFT_READY_ID = '0199c000-0000-7000-8000-0000000228d2';

/** Two drafts on the open case: Avery's lacks legal custody, Riley's is complete. */
export const OOH_228_DRAFTS = {
  ...SERVICE_CASE_OPEN,
  members: [...SERVICE_CASE_OPEN.members, { personId: CHILD_TWO.id, roles: ['child'], person: CHILD_TWO }],
  removals: [draft(DRAFT_BLOCKED_ID, CHILD_ONE, false), draft(DRAFT_READY_ID, CHILD_TWO, true)],
  removalChildren: [CHILD_ONE, CHILD_TWO].map((child) => ({
    personId: child.id,
    child,
    safetyRecommendation: unsafeCase,
    removalDate: null,
    removal: null,
    inCare: false,
    placement: null,
  })),
};

/** The open case with two children and no removal: both may be ticked. */
export const OOH_228_OPEN = {
  ...SERVICE_CASE_OPEN,
  members: OOH_228_DRAFTS.members,
  removals: [],
  removalChildren: OOH_228_DRAFTS.removalChildren,
};

/** Increment 250's PLACEMENT DETAILS for the first provider. */
export const PROVIDER_DETAILS = {
  providerId: PROVIDERS[1]!.id,
  externalId: PROVIDERS[1]!.externalId,
  name: PROVIDERS[1]!.name,
  organizationName: 'SYN Family Services',
  address: '3 SYN Avenue, Demo City',
  primaryWorker: 'SYN Licensing Worker',
  phone: '555-0100',
};

export const REMOVAL_MANNERS = [
  { key: 'court-ordered', label: 'Judicial determination' },
  { key: 'voluntary', label: 'Voluntary placement' },
  { key: 'safe-haven', label: 'Safe haven' },
];

export const PLACEMENT_REMINDERS: { key: string; label: string }[] = (
  [
    ['court-order', 'Court order upload'],
    ['family-meeting', 'Family involvement meeting notes'],
    ['health-history', 'Health history updates for the child/children'],
    ['safety-checks', 'Physical safety checks and reports upload'],
    ['best-interest', 'Best interest determination assessment'],
    ['transportation', 'Transportation plan'],
  ] as const
).map(([key, label]) => ({ key, label }));

/**
 * Increment 228: the steps to the new-placement form for one child (Placement tab, tick the child,
 * + Add, Create a Placement, Continue). The section's tab must already be open.
 */
export async function startPlacement(page: import('@playwright/test').Page, child: string): Promise<void> {
  await page
    .getByRole('tablist', { name: 'Removal and placement' })
    .getByRole('tab', { name: 'Placement' })
    .click();
  await page
    .getByRole('group', { name: /tick the children, then Add/ })
    .getByRole('checkbox', { name: child })
    .check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: `Add for ${child}` });
  await chooser.getByLabel('Create a Placement for the child/children').check();
  await chooser.getByRole('button', { name: 'Continue' }).click();
}

/** Increment 228: open the Placement tab of the section. */
export async function placementTab(page: import('@playwright/test').Page): Promise<void> {
  await page
    .getByRole('tablist', { name: 'Removal and placement' })
    .getByRole('tab', { name: 'Placement' })
    .click();
}
