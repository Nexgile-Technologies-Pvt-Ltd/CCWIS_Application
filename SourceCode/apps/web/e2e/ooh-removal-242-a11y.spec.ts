import { expect, type Page, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { DRAFT_READY_ID, REMOVAL_MANNERS } from './fixtures-ooh-228';
import {
  B4_CODES,
  OOH_242_OPEN,
  OOH_242_SUBMITTED,
  PENDING_APPROVAL_ID,
  PROFILE_DISABILITIES,
  REMOVAL_TRAIL,
} from './fixtures-ooh-242';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 242 (spec part B, B4; OOH-18 to OOH-24): the Child Removal form matches B4. The
 * sub-sections Removal / Shelter Authorization / Audit Log; the placed-on-entry list; Circumstances
 * At Removal with the instruction and Does not Apply by default; the caregiver's address from the
 * person card and the same-address question; the efforts multi-select with the conditional reason;
 * "Please fill required field"; the Disability Details band (GET HISTORY, the none-apply
 * confirmation, its own Save and toast); and the supervisor's Removal Status Review and Removal
 * History with APPROVE and REJECT (a comment required). Zero WCAG 2.2 AA violations on every
 * project. Synthetic data only.
 */
test.describe.configure({ timeout: 90_000 });

interface Sent {
  method: string;
  path: string;
  body: Record<string, unknown>;
  ifMatch: string | undefined;
}

async function setUp(page: Page, view: unknown): Promise<Sent[]> {
  const sent: Sent[] = [];
  const record = async (route: import('@playwright/test').Route, json: unknown, status = 200) => {
    const req = route.request();
    sent.push({
      method: req.method(),
      path: new URL(req.url()).pathname,
      body: (req.postDataJSON() ?? {}) as Record<string, unknown>,
      ifMatch: req.headers()['if-match'],
    });
    await route.fulfill({ status, json });
  };
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_OPEN.id}`, (route) =>
    route.fulfill({ json: view }),
  );
  await page.route('**/api/v1/config/code-tables/removal-manner/values', (route) =>
    route.fulfill({ json: REMOVAL_MANNERS }),
  );
  for (const [table, json] of Object.entries(B4_CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) => route.fulfill({ json }));
  await page.route('**/api/v1/approvals/subjects/casework.removal/*/trail', (route) =>
    route.fulfill({ json: route.request().url().includes(DRAFT_READY_ID) ? REMOVAL_TRAIL : [] }),
  );
  await page.route('**/api/v1/casework/cases/*/children/*/disabilities', (route) =>
    route.request().method() === 'PUT'
      ? record(route, PROFILE_DISABILITIES)
      : route.fulfill({ json: PROFILE_DISABILITIES }),
  );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_OPEN.id}/removals`, (route) =>
    record(route, { id: 'syn-new-removal' }, 201),
  );
  await page.route('**/api/v1/work/approvals/*/decide', (route) =>
    record(route, { id: 'ok', status: 'done' }, 201),
  );
  return sent;
}

async function openForm(page: Page): Promise<void> {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await page
    .getByRole('group', { name: /tick the children to remove/ })
    .getByRole('checkbox', { name: 'Avery Testcase' })
    .check();
}

test('the B4 removal fields: sub-sections, lists, default toggles, caregiver address and the efforts reason', async ({
  page,
}) => {
  await setUp(page, OOH_242_OPEN);
  await openForm(page);
  const form = page.getByRole('group', { name: 'Record a removal' });
  const sections = form.getByRole('tablist', { name: 'Child removal sections' });
  await expect(sections.getByRole('tab')).toHaveText(['Removal', 'Shelter Authorization', 'Audit Log']);
  await expect(sections.getByRole('tab', { name: 'Removal' })).toHaveAttribute('aria-selected', 'true');

  await expect(form.getByLabel('Environment at Removal')).toBeVisible();
  await expect(form.getByLabel('Family Structure')).toBeVisible();
  const entry = form.getByLabel(/Where is the child going to be placed on entry\?/);
  await expect(entry.getByRole('option')).toHaveText([
    'Choose…',
    'Adult Correctional Facility',
    'Agency Foster Home',
    'Detention',
    'Group Home',
    'Kinship Home (Relative or "Fictive Kin")',
    'Medical Hospital',
  ]);
  await expect(form.getByLabel('Legal custody')).toHaveCount(0);

  const circumstances = form.getByRole('group', { name: /^Circumstances At Removal/ });
  await expect(circumstances).toHaveAccessibleDescription(
    'Please review the following list of Circumstances at Removal and select ALL that apply to this child.',
  );
  for (const row of ['Abandonment', 'Neglect', 'Sex Trafficking', 'Sexual Abuse'])
    await expect(circumstances.getByRole('group', { name: row }).getByLabel('Does not Apply')).toBeChecked();
  await circumstances.getByRole('group', { name: 'Neglect' }).getByLabel('Applies', { exact: true }).check();

  // The primary caregiver's address comes from the person card; No shows the physical address.
  await form.getByLabel('Primary Caregiver', { exact: true }).selectOption({ label: 'Jordan Testcase' });
  await expect(form.getByLabel(/Address of Primary Caregiver/)).toHaveValue('1 SYN Lane, SYN Town, MN 55101');
  await expect(form.getByLabel('Physical address from where child was removed')).toHaveCount(0);
  await form
    .getByRole('group', { name: 'Child Home Address Same as Primary Caregiver address?' })
    .getByLabel('No')
    .check();
  await expect(form.getByLabel('Physical address from where child was removed')).toBeVisible();
  await expect(form.getByLabel('Address of Secondary Caregiver')).toBeVisible();

  // The efforts multi-select: only the emergent-nature answer asks the reason, with its four options.
  const efforts = form.getByRole('group', { name: /Reasonable efforts made to prevent child removal/ });
  await efforts.getByLabel('Child Care').check();
  await expect(form.getByLabel(/Reason for not making reasonable efforts/)).toHaveCount(0);
  await efforts.getByLabel(/Due to the Emergent Nature of the Situation/).check();
  const reason = form.getByLabel(/Reason for not making reasonable efforts/);
  await expect(reason.getByRole('option')).toHaveCount(5);
  await expect(form.getByLabel('Factors at Removal')).toBeVisible();
  await expectAccessible(page);

  // Sub-sections are WAI-ARIA tabs.
  await sections.getByRole('tab', { name: 'Removal' }).press('ArrowRight');
  await expect(sections.getByRole('tab', { name: 'Shelter Authorization' })).toBeFocused();
  const shelter = form.getByRole('group', { name: /Shelter Authorization completed\?/ });
  await shelter.getByLabel('Yes').check();
  await expect(form.getByRole('group', { name: /Completed by/ }).getByRole('radio')).toHaveCount(2);
  await expect(form.getByLabel('Uploaded Manually')).toBeVisible();
  await expect(form.getByLabel('Uploaded via System')).toBeVisible();
  await expectAccessible(page);
  await sections.getByRole('tab', { name: 'Shelter Authorization' }).press('End');
  await expect(form.getByText('The audit log starts when the removal is saved.')).toBeVisible();
});

test('SAVE AS DRAFT with a missing field says "Please fill required field" and leads to it; complete, it saves', async ({
  page,
}) => {
  const sent = await setUp(page, OOH_242_OPEN);
  await openForm(page);
  const form = page.getByRole('group', { name: 'Record a removal' });
  await page.getByRole('button', { name: 'Save as draft' }).click();
  const missing = page.getByRole('alert').filter({ hasText: 'Please fill required field' });
  await expect(missing).toBeVisible();
  await expect(missing.getByRole('link', { name: 'Address of Primary Caregiver' })).toBeVisible();
  await expectAccessible(page);
  await missing.getByRole('link', { name: 'Shelter Authorization completed?' }).click();
  await expect(form.getByRole('tab', { name: 'Shelter Authorization' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    form.getByRole('group', { name: /Shelter Authorization completed\?/ }).getByLabel('Yes'),
  ).toBeFocused();
  await form
    .getByRole('group', { name: /Shelter Authorization completed\?/ })
    .getByLabel('No')
    .check();
  await form.getByRole('tab', { name: 'Removal' }).click();

  await form.getByLabel(/Where is the child going to be placed on entry\?/).selectOption('kinship-home');
  await form.getByRole('group', { name: 'Neglect' }).getByLabel('Applies', { exact: true }).check();
  await form.getByLabel('Primary Caregiver', { exact: true }).selectOption({ label: 'Jordan Testcase' });
  await form
    .getByRole('group', { name: /^Address Verified/ })
    .getByLabel('Yes')
    .check();
  const efforts = form.getByRole('group', { name: /Reasonable efforts made to prevent child removal/ });
  await efforts.getByLabel(/Due to the Emergent Nature of the Situation/).check();
  await form.getByLabel(/Reason for not making reasonable efforts/).selectOption('imminent-danger');
  await form.getByLabel('Factors at Removal').fill('SYN: no adult at home.');
  await form.getByLabel(/^Narrative/).fill('SYN: the child was found alone at home.');
  await form
    .getByRole('radio', { name: 'Exam or assessment conducted and none of the conditions apply' })
    .check();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Please fill required field')).toHaveCount(0);
  await expect.poll(() => sent.filter((s) => s.path.endsWith('/removals')).length).toBe(1);
  const body = sent.find((s) => s.path.endsWith('/removals'))!.body;
  expect(body).not.toHaveProperty('legalCustody');
  expect(body['placedOnEntry']).toBe('kinship-home');
  expect(body['efforts']).toEqual({
    factors: 'SYN: no adult at home.',
    made: ['emergent-no-efforts'],
    reasonNotMade: 'imminent-danger',
  });
  expect(body['circumstanceAnswers']).toEqual({
    abandonment: 'does-not-apply',
    neglect: 'applies',
    'sex-trafficking': 'does-not-apply',
    'sexual-abuse': 'does-not-apply',
  });
  expect(body['disability']).toMatchObject({
    diagnosed: 'none-apply',
    conditions: { adhd: 'no', autism: 'no', 'developmental-delay': 'no' },
  });
  expect(body['shelterAuthorization']).toEqual({ completed: 'no' });
});

test('the Disability Details band: GET HISTORY, the none-apply confirmation, its own Save and toast', async ({
  page,
}) => {
  const sent = await setUp(page, OOH_242_OPEN);
  await openForm(page);
  const band = page.getByRole('group', { name: 'Disability Details' });
  await band.getByRole('button', { name: 'Get history' }).click();
  await expect(band.getByRole('radio', { name: 'Select Disability' })).toBeChecked();
  await expect(band.getByText('Please answer all the questions below.')).toBeVisible();
  await expect(band.getByRole('group', { name: 'ADHD' }).getByLabel('Yes')).toBeChecked();
  await band.getByRole('group', { name: 'Autism Spectrum Disorder' }).getByLabel('Unknown').check();

  // "None apply" while an item is Yes or Unknown asks first; CANCEL keeps the answers.
  const none = band.getByRole('radio', {
    name: 'Exam or assessment conducted and none of the conditions apply',
  });
  await none.check();
  const confirm = page.getByRole('dialog', { name: 'Reset the disabilities?' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText(
    "This action will reset all individual disabilities marked as 'Yes/Unknown' to 'No', Are you sure you want to proceed?",
  );
  await expectAccessible(page);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(band.getByRole('radio', { name: 'Select Disability' })).toBeChecked();
  await expect(band.getByRole('group', { name: 'ADHD' }).getByLabel('Yes')).toBeChecked();

  // Its own Save needs every item answered.
  await band.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(band.getByRole('alert')).toHaveText('Please fill required field');

  await none.check();
  await confirm.getByRole('button', { name: 'Yes' }).click();
  for (const item of ['ADHD', 'Autism Spectrum Disorder', 'Developmental Delay'])
    await expect(band.getByRole('group', { name: item }).getByLabel('No', { exact: true })).toBeChecked();
  await band.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(band.getByRole('status')).toHaveText('Disabilities Saved successfully');
  const put = sent.find((s) => s.method === 'PUT' && s.path.endsWith('/disabilities'))!;
  expect(put.body).toEqual({
    diagnosed: 'none-apply',
    conditions: { adhd: 'no', autism: 'no', 'developmental-delay': 'no' },
    details: {},
  });
  await expectAccessible(page);
});

test('supervisor: Removal Status Review and Removal History, REJECT needs a comment, APPROVE toasts', async ({
  page,
}) => {
  const sent = await setUp(page, OOH_242_SUBMITTED);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  const episode = page.getByRole('article', { name: /Riley Testcase · removal/ });
  const review = episode.getByRole('region', { name: 'Removal Status Review' });
  await expect(review.getByText(/Sent by SYN Case Worker/)).toBeVisible();
  const history = review.getByRole('table', { name: /Removal history of removal/ });
  await expect(history.getByRole('row')).toHaveCount(3);
  await expect(history).toContainText('SYN: add the secondary caregiver.');
  await expectAccessible(page);

  await review.getByRole('button', { name: 'Reject' }).click();
  const comment = review.getByLabel(/^Comment/);
  await expect(comment).toBeFocused();
  await review.getByRole('button', { name: 'Reject' }).click();
  await expect(review.getByRole('alert').filter({ hasText: 'Please fill required field' })).toBeVisible();
  expect(sent.filter((s) => s.path.endsWith('/decide'))).toEqual([]);
  await comment.fill('SYN: record the shelter authorization.');
  await review.getByRole('button', { name: 'Reject' }).click();
  await expect.poll(() => sent.filter((s) => s.path.endsWith('/decide')).length).toBe(1);
  expect(sent[0]).toMatchObject({
    path: `/api/v1/work/approvals/${PENDING_APPROVAL_ID}/decide`,
    body: { decision: 'return', note: 'SYN: record the shelter authorization.' },
    ifMatch: '3',
  });

  await page.reload();
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await page
    .getByRole('article', { name: /Riley Testcase · removal/ })
    .getByRole('region', { name: 'Removal Status Review' })
    .getByRole('button', { name: 'Approve', exact: true })
    .click();
  await expect(page.getByText('Child removal approved successfully')).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ body: { decision: 'approve' }, ifMatch: '3' });
  // A draft has no decision to take.
  const draft = page.getByRole('article', { name: /Avery Testcase · removal/ });
  await expect(draft.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
});
