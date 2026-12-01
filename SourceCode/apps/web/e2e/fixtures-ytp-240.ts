import { expect, type Locator, type Page } from '@playwright/test';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 240 (B14): the mocked youth transition plan the mocked specs share: code tables, the
 * domain menu, the form, a version, the view, the routes (`ytpApi`) and `openYtp`. Synthetic data.
 */
export const YN = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
];
export const CODES: Record<string, { key: string; label: string }[]> = {
  'ytp-yes-no': YN,
  'ytp-yes-no-unsure': [...YN, { key: 'unsure', label: 'Unsure' }],
  'ytp-education-status': [
    { key: 'full-time', label: 'Attending Full Time' },
    { key: 'part-time', label: 'Part Time' },
  ],
  'ytp-applied-for': [
    { key: 'fafsa', label: 'FAFSA' },
    { key: 'etv', label: 'Education & Training Vouchers (ETV)' },
  ],
};
export const MENU = [
  ['summary', 'SUMMARY', '', 'topic', 'Summary details entered successfully'],
  ['education', 'EDUCATION', 'EDUCATION & EMPLOYMENT', 'school', 'Education details entered successfully'],
  ['employment', 'EMPLOYMENT', 'EDUCATION & EMPLOYMENT', 'work', 'Employment details entered successfully'],
  ['transportation', 'TRANSPORTATION', '', 'directions_bus', 'Transportation entered successfully'],
  ['documentation', 'DOCUMENTATION', '', 'folder', 'Documentation details entered successfully'],
  ['financial', 'FINANCIAL EMPOWERMENT', '', 'account_balance', 'Financial details entered successfully'],
  ['housing', 'SAFE & STABLE Housing', '', 'home', 'Housing details entered successfully'],
  ['community', 'Community, Culture & Social Life', 'WELL-BEING & CIVIC ENGAGEMENT', 'groups', 'Saved'],
  ['self-care', 'SELF-CARE & HEALTH', 'WELL-BEING & CIVIC ENGAGEMENT', 'medical_services', 'Saved'],
  ['connections', 'PERMANENT & SUPPORTIVE CONNECTIONS', '', 'people', 'Saved'],
  ['meeting', 'YTP MEETING', '', 'event', 'YTP Meeting details entered successfully'],
].map(([section, label, group, icon, savedMessage]) => ({ section, label, group, icon, savedMessage }));

export const FIELDS: Record<string, unknown[]> = {
  financial: [
    { key: 'bankName', label: 'Bank Name', type: 'text' },
    { key: 'savingsGoal', label: 'Savings for exiting foster care: Goal $', type: 'currency', min: 0 },
    { key: 'savedAmount', label: 'Amount Currently Saved', type: 'currency', min: 0 },
  ],
  summary: [
    { key: 'meetingOn', label: 'Date of Meeting', type: 'date' },
    { key: 'timeFrame', label: 'YTP Timeframe', type: 'text' },
    { key: 'pronouns', label: 'Pronouns', type: 'text' },
    { key: 'age', label: 'Age', type: 'text' },
    { key: 'birthDate', label: 'DOB', type: 'text' },
    { key: 'genderIdentity', label: 'Gender Identity', type: 'text' },
    { key: 'pregnant', label: 'Pregnant?', type: 'radio', codeTable: 'ytp-yes-no-unsure' },
    { key: 'dreams', label: "YOUTH'S DREAMS/PASSIONS & GOALS", type: 'textarea' },
  ],
  education: [
    { key: 'goal', label: 'Education Goal', type: 'textarea', required: true },
    { key: 'status', label: 'Current Educational Status', type: 'radio', codeTable: 'ytp-education-status' },
    {
      key: 'moreSchool',
      label: 'Attending More School After High School?',
      type: 'radio',
      codeTable: 'ytp-yes-no',
      required: true,
    },
    {
      key: 'educationActions',
      label: 'Action items',
      type: 'grid',
      addLabel: '+Add',
      columns: [
        { key: 'needed', label: "What's Needed for Me to Meet My Goals?", type: 'text' },
        { key: 'need', label: 'What Will I Need?', type: 'text' },
        { key: 'support', label: 'Who will support?', type: 'text' },
      ],
    },
    { key: 'progress', label: 'Progress on Education Goals', type: 'textarea' },
  ],
  meeting: [
    { key: 'facilitatedBy', label: 'YTP Meeting Facilitated By', type: 'text' },
    { key: 'signatures', label: 'Signatures', type: 'guidance' },
    {
      key: 'youthSignedOriginal',
      label: "Youth's Signature obtained on original document",
      type: 'checkbox',
    },
    { key: 'youthSignedOn', label: 'Youth Sign Date', type: 'date', required: true },
    { key: 'caseworkerSignedOn', label: 'Caseworker Sign Date', type: 'date', required: true },
  ],
};
export const FORM = {
  key: 'casework.transition-plan',
  version: 1,
  sections: MENU.map((m) => ({
    key: m.section,
    label: m.label,
    icon: m.icon,
    fields: FIELDS[m.section ?? ''] ?? [{ key: 'goal', label: 'Goal', type: 'textarea' }],
  })),
};
export const auto = (field: string, sourceLabel: string, text: string | null, status = 'ok') => ({
  field,
  source: 'x',
  sourceLabel,
  status,
  text,
});

export const version = (over: Record<string, unknown> = {}) => ({
  id: 'SYN-ytp-1',
  version: 3,
  versionNo: 1,
  youthPersonId: PERSONS.child.id,
  youthName: 'Avery Testcase',
  rangeType: 'period',
  rangeLabel: '0–60 days: 2026-09-01 – 2026-10-31',
  timeFrame: '0-60-days',
  periodFrom: '2026-09-01',
  periodTo: '2026-10-31',
  createdOn: '2026-11-02',
  status: 'draft',
  statusLabel: 'Draft',
  editable: true,
  sections: { education: { goal: 'SYN: finish high school.', moreSchool: 'yes' } },
  initial: { education: { goal: 'SYN: finish high school.', moreSchool: 'yes' } },
  done: ['education'],
  automatic: {
    summary: [
      auto('timeFrame', 'Automatic: the period or date range chosen', '0–60 days: 2026-09-01 – 2026-10-31'),
      auto('age', "Automatic: worked out from the youth's date of birth", '15'),
      auto('birthDate', "Automatic: the date of birth on the youth's person record", '2011-03-04'),
      auto('genderIdentity', "Automatic: the Gender on the youth's person record", 'Female'),
    ],
  },
  snapshotOn: '2026-11-05',
  documents: [],
  copiedFromVersionNo: null,
  supervisorName: null,
  submittedByName: null,
  submittedOn: null,
  decidedByName: null,
  decidedOn: null,
  approvedOn: null,
  decisionNote: null,
  checks: [
    { key: 'youth-age', label: 'The youth is 14 or over', met: true, detail: 'Old enough' },
    {
      key: 'required-answered',
      label: 'Every required answer is given',
      met: false,
      detail: 'Missing in YTP MEETING',
    },
  ],
  canCopy: false,
  approval: null,
  ...over,
});

export const view = (versions: unknown[]) => ({
  today: '2026-11-05',
  minAge: 14,
  rangeTypes: [
    { key: 'period', label: 'Period Range' },
    { key: 'date', label: 'Date Range' },
  ],
  timeFrames: [
    { frame: '0-60-days', label: '0–60 days', order: 1, fromDay: 0, toDay: 60 },
    { frame: '61-days-6-months', label: '61 days – 6 months', order: 2, fromDay: 61, toDay: 182 },
  ],
  subcategories: [
    { key: 'youth-signed', label: 'Youth signed document' },
    { key: 'other', label: 'Other' },
  ],
  menu: MENU,
  form: FORM,
  automatic: {
    summary: [{ field: 'timeFrame' }, { field: 'age' }, { field: 'birthDate' }, { field: 'genderIdentity' }],
  },
  youths: [
    { personId: PERSONS.child.id, name: 'Avery Testcase', age: 15, eligible: true, removalOn: '2026-09-01' },
  ],
  versions,
});

export async function ytpApi(page: Page, versions: unknown[]) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  await mockApi(page);
  await page.route('**/api/v1/config/code-tables/ytp-*/values', (route) => {
    const table = /code-tables\/([^/]+)\/values/.exec(route.request().url())?.[1] ?? '';
    return route.fulfill({ json: CODES[table] ?? [] });
  });
  await page.route('**/api/v1/users?capability=*', (route) =>
    route.fulfill({ json: [{ id: 'SYN-sup-1', displayName: 'SYN Supervisor Park' }] }),
  );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/transition-plans`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: view(versions) })
      : (calls.push({ method: 'POST', path: 'create', body: route.request().postDataJSON() }),
        route.fulfill({ status: 201, json: { id: 'SYN-ytp-new' } })),
  );
  await page.route('**/api/v1/casework/transition-plans/**', (route) => {
    calls.push({
      method: route.request().method(),
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({
      status: route.request().method() === 'PUT' ? 200 : 201,
      json: { id: 'SYN-ytp-2' },
    });
  });
  await page.route('**/api/v1/work/approvals/*/decide', (route) => {
    calls.push({
      method: 'POST',
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ status: 201, json: {} });
  });
  return calls;
}

export async function openYtp(page: Page): Promise<Locator> {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Service log' }).click();
  const ytp = page.getByRole('region', { name: 'Youth Transition Plan' });
  await expect(ytp.getByRole('heading', { name: 'Youth Transition Plan', level: 2 })).toBeVisible();
  return ytp;
}
