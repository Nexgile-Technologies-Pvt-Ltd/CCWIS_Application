import { expect, type Page, test } from '@playwright/test';
import { PERSONS } from './fixtures-cps-ir';
import { EDUCATION_RECORD } from './fixtures-education';
import { PERSON_PROFILE } from './fixtures-person';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { pickSection } from './sub-sections';

/**
 * Increment 247 (OOH-37; part B, B11): the social history per child. The child picker, the four
 * sub-sections in a vertical section menu (each with an icon), the B11 labels, SAVE / CANCEL with
 * no approval, + HISTORY opening Select Record (an earlier version read-only) and the three school
 * grids of Details from the child's Education records. Zero WCAG 2.1 AA violations. Synthetic only.
 */
const CHILD = PERSONS.child.id;
const PLACEMENT =
  'Describe What Happened to Necessitate Placement (include events, dates, persons involved, and effectiveness of prevention efforts.)';
const FAMILY =
  'Family History (include family relations, living arrangement history, previous agency contacts, past and current legal/court involvement, substance abuse and mental health history, educational and employment experience, etc.)';
const DESCRIPTION =
  'Description of child on entry (include physical description, distinguishing features, personality, positive attributes and strengths and limitations, likes/dislikes, special talents, limitations or behaviors towards placement, etc.)';

const notes = (key: string, label: string) => ({
  key,
  label,
  type: 'textarea',
  required: true,
  maxLength: 8000,
});
const col = (key: string, label: string, prefill: string, type = 'text', codeTable?: string) => ({
  key,
  label,
  type,
  prefill,
  readOnly: true,
  ...(codeTable ? { codeTable } : {}),
});
/** The product default `casework.social-history` v2 (packages/model case-records.ts). */
const FORM_V2 = {
  definition: {
    key: 'casework.social-history',
    version: 2,
    sections: [
      {
        key: 'record',
        label: 'Child',
        fields: [{ key: 'child', label: 'Child', type: 'select', codeTable: 'case-persons', required: true }],
      },
      {
        key: 'necessitate-placement',
        label: 'Necessitate Placement',
        icon: 'home',
        fields: [notes('placement', PLACEMENT)],
      },
      {
        key: 'family-history',
        label: 'Family History',
        icon: 'groups',
        fields: [notes('familyHistory', FAMILY)],
      },
      {
        key: 'child-description',
        label: 'Description of Child on entry',
        icon: 'person',
        fields: [notes('childDescription', DESCRIPTION)],
      },
      {
        key: 'details',
        label: 'Details',
        icon: 'school',
        fields: [
          {
            key: 'schoolAtPlacement',
            label: 'School Attended at Time of Placement',
            type: 'grid',
            readOnly: true,
            prefillRows: 'child.education.at-placement',
            columns: [
              col('typeOfClass', 'Type of Class', 'educationProgram', 'select', 'education-program'),
              col('address', 'Address', 'address'),
              col('telephone', 'Telephone Number', 'officePhone', 'phone'),
              col('schoolSetting', 'School Setting', 'schoolSetting', 'select', 'school-setting'),
              col('grade', 'Grade', 'currentGrade', 'select', 'education-level'),
              col('lastAttendedOn', 'Date Last attended', 'toOn', 'date'),
              col('exitOn', 'School Exit Date', 'toOn', 'date'),
            ],
          },
          {
            key: 'schoolProgress',
            label: 'School Progress',
            type: 'grid',
            readOnly: true,
            prefillRows: 'child.education',
            columns: [
              col('school', 'School Name', 'school'),
              col('entryOn', 'Entry Date', 'enrolledOn', 'date'),
              col('exitOn', 'Exit Date', 'toOn', 'date'),
              col(
                'behavioralProblems',
                'Behavioral Problems',
                'disciplinaryAction',
                'select',
                'disciplinary-action',
              ),
              col('quarterlyGrades', 'Quarterly Grades', 'quarterlyGrades'),
              col('schoolSchedule', 'School Schedule', 'schoolSchedule'),
            ],
          },
          {
            key: 'schoolHistory',
            label: 'School History',
            type: 'grid',
            readOnly: true,
            prefillRows: 'child.education',
            columns: [
              col('school', 'School Name', 'school'),
              col('schoolAddress', 'School Address', 'address'),
              col('telephone', 'Telephone', 'officePhone', 'phone'),
              col('currentGrade', 'Current Grade', 'currentGrade', 'select', 'education-level'),
              col('entryOn', 'Entry Date', 'enrolledOn', 'date'),
              col('exitOn', 'Exit Date', 'toOn', 'date'),
              col('exitReason', 'Exit Reason', 'exitReason', 'select', 'school-exit-reason'),
            ],
          },
        ],
      },
    ],
  },
  version: 2,
};

const record = (id: string, on: string, answers: Record<string, string>) => ({
  id,
  kind: 'casework.social-history',
  formKey: 'casework.social-history',
  answers,
  completedAt: on,
  completedBy: 'syn-user-0001',
});
const RECORDS = [
  record('syn-sh-legacy', '2026-10-01T10:00:00Z', {
    placement: 'SYN whole-case narrative.',
    familyHistory: 'SYN whole-case family.',
    childDescription: 'SYN whole-case child.',
  }),
  record('syn-sh-1', '2026-10-20T10:00:00Z', {
    child: CHILD,
    placement: 'SYN first child version.',
    familyHistory: 'SYN family history v1.',
    childDescription: 'SYN child on entry v1.',
  }),
  record('syn-sh-2', '2026-11-02T10:00:00Z', {
    child: CHILD,
    placement: 'SYN current child version.',
    familyHistory: 'SYN family history v2.',
    childDescription: 'SYN child on entry v2.',
  }),
];

/** A second, earlier school that ended before the removal. */
const EARLIER_SCHOOL = {
  school: 'SYN Birch Primary School',
  enrolledOn: '2024-09-01',
  fromOn: '2024-09-01',
  toOn: '2025-06-15',
  exitReason: 'transferred',
  disciplinaryAction: 'none',
  schoolSchedule: 'SYN full day',
  currentGrade: 'grade-1',
};

async function openTab(page: Page, records = RECORDS, editable = true) {
  const view = {
    ...SERVICE_CASE_IN_CARE,
    tabs: ['relationships', 'contacts', 'plan', 'social-history', 'removal', 'closure'],
    isFamilyWorker: editable,
    records,
  };
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}`, (route) =>
    route.fulfill({ json: view }),
  );
  await page.route('**/api/v1/work/forms/casework.social-history', (route) =>
    route.fulfill({ json: FORM_V2 }),
  );
  await page.route(`**/api/v1/persons/${CHILD}/profile`, (route) =>
    route.fulfill({
      json: {
        ...PERSON_PROFILE,
        sections: {
          ...PERSON_PROFILE.sections,
          education: {
            restricted: false,
            items: [
              { id: 'e1', ...EDUCATION_RECORD, educationProgram: 'general', schoolSetting: 'public' },
              { id: 'e0', ...EARLIER_SCHOOL },
            ],
          },
        },
      },
    }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await pickSection(page, 'tab', { name: 'Social history', exact: true });
  await expect(page.getByRole('heading', { name: 'Social history', level: 2 })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('OOH-37: the child, the four sub-sections with the B11 labels, and the current record', async ({
  page,
}) => {
  await openTab(page);
  await expect(page.getByLabel(/^Child/)).toHaveValue(CHILD);
  await expect(page.getByText('Current record recorded')).toBeVisible();
  const menu = page.getByRole('tablist', { name: 'Social history sections' });
  await expect(menu.getByRole('tab', { includeHidden: true })).toHaveText([
    'Necessitate Placement',
    'Family History',
    'Description of Child on entry',
    'Details',
  ]);
  // One icon per item (the done or missing marks are icons too).
  await expect(menu.locator('ds-icon.ico')).toHaveCount(4);
  await expect(page.getByLabel(PLACEMENT, { exact: false })).toHaveValue('SYN current child version.');
  await pickSection(menu, 'tab', { name: 'Family History' });
  await expect(page.getByLabel(FAMILY, { exact: false })).toHaveValue('SYN family history v2.');
  await pickSection(menu, 'tab', { name: 'Description of Child on entry' });
  await expect(page.getByLabel(DESCRIPTION, { exact: false })).toHaveValue('SYN child on entry v2.');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  // No approval step.
  await expect(page.getByRole('button', { name: /Submit|Approve/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('B11: SAVE files a new version for the child; CANCEL puts the current record back', async ({ page }) => {
  let body: { answers: Record<string, string> } | null = null;
  await page.route(
    `**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/records/social-history`,
    async (route) => {
      body = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: { id: SERVICE_CASE_IN_CARE.id } });
    },
  );
  await openTab(page);
  const placement = page.getByLabel(PLACEMENT, { exact: false });
  await placement.fill('SYN edited and then cancelled.');
  await expect(page.getByText('Changes not saved')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(placement).toHaveValue('SYN current child version.');
  // A required narrative left empty: the error summary names it and its sub-section opens.
  await placement.fill('SYN third version.');
  await pickSection(page, 'tab', { name: 'Family History' });
  await page.getByLabel(FAMILY, { exact: false }).fill('');
  await pickSection(page, 'tab', { name: 'Necessitate Placement' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Check the social history')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Family History' })).toHaveAttribute('aria-selected', 'true');
  await expectAccessible(page);
  expect(body).toBeNull();
  await page.getByLabel(FAMILY, { exact: false }).fill('SYN family history v3.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => body).not.toBeNull();
  expect(body!.answers).toEqual({
    child: CHILD,
    placement: 'SYN third version.',
    familyHistory: 'SYN family history v3.',
    childDescription: 'SYN child on entry v2.',
  });
});

test('+ HISTORY opens Select Record; an earlier version opens read-only', async ({ page }) => {
  await openTab(page);
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Select Record' });
  await expect(dialog).toBeVisible();
  const rows = dialog.getByRole('row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText('Current');
  await expect(rows.nth(3)).toContainText('Whole case');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Open version 2' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Earlier version (read-only)')).toBeVisible();
  await expect(page.getByText('SYN first child version.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Back to the current record' }).click();
  await expect(page.getByLabel(PLACEMENT, { exact: false })).toHaveValue('SYN current child version.');
});

test("Details: the three school grids from the child's Education records", async ({ page }) => {
  await openTab(page);
  await pickSection(page, 'tab', { name: 'Details' });
  const atPlacement = page.getByRole('table', { name: 'School Attended at Time of Placement' });
  await expect(atPlacement.getByRole('columnheader')).toHaveText([
    'Type of Class',
    'Address',
    'Telephone Number',
    'School Setting',
    'Grade',
    'Date Last attended',
    'School Exit Date',
  ]);
  // Only the school the child attended on the removal date.
  await expect(atPlacement.getByRole('row')).toHaveCount(2);
  await expect(atPlacement).toContainText('General education');
  await expect(atPlacement).toContainText('101 Synthetic Avenue, Synthville');
  await expect(atPlacement).toContainText('Public school');
  const progress = page.getByRole('table', { name: 'School Progress' });
  await expect(progress.getByRole('columnheader')).toHaveText([
    'School Name',
    'Entry Date',
    'Exit Date',
    'Behavioral Problems',
    'Quarterly Grades',
    'School Schedule',
  ]);
  await expect(progress.getByRole('row')).toHaveCount(3);
  const history = page.getByRole('table', { name: 'School History' });
  await expect(history.getByRole('columnheader')).toHaveText([
    'School Name',
    'School Address',
    'Telephone',
    'Current Grade',
    'Entry Date',
    'Exit Date',
    'Exit Reason',
  ]);
  await expect(history).toContainText('SYN Birch Primary School');
  await expect(history).toContainText('Transferred to another school');
  await expectAccessible(page);
});

test('read-only without edit rights; a child without a record says so', async ({ page }) => {
  await openTab(page, [RECORDS[0]!], false);
  await expect(
    page.getByText('No social history for this child yet; 1 whole-case version recorded earlier.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await expect(page.getByText('Not recorded').first()).toBeVisible();
  await expectAccessible(page);
});
