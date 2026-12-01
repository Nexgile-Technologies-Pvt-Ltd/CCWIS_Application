import { expect, test } from '@playwright/test';
import { CONTACT_HISTORY, CONTACT_SETTINGS, CPS_NOTES } from './fixtures-contacts';
import { CASE } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 150 (CJAMS contact notes, v1 f0132–f0144): the notes grid with Filter / Search / Sort,
 * Actions and the count; the Notes and History dialogs; Add Notes with the required fields, travel
 * duration, "+ Other person", Source, the rich-text editor, documents after the first save and the
 * "last saved" bar. Zero WCAG 2.1 AA violations at desktop and 390 px.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
  // The CPS case with its notes (CJAMS notes grid) and one note's history.
  await page.route(`**/api/v1/investigation/cases/${CASE.id}`, (route) =>
    route.fulfill({ json: { ...CASE, contactNotes: CPS_NOTES, contactSettings: CONTACT_SETTINGS } }),
  );
  await page.route(`**/api/v1/investigation/cases/${CASE.id}/contacts/ct-1/history`, (route) =>
    route.fulfill({ json: CONTACT_HISTORY }),
  );
  const base = `**/api/v1/investigation/cases/${CASE.id}/contacts`;
  await page.route(base, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: { id: CASE.id, contactId: 'ct-new', version: 0 } })
      : route.fallback(),
  );
  await page.route(`${base}/ct-new`, (route) =>
    route.fulfill({ json: { id: 'ct-new', version: 1, updatedAt: new Date().toISOString() } }),
  );
});

test('the notes grid: count, pinned note, persons with roles, filter, search, sort, dialogs', async ({
  page,
}) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  await expect(page.getByText('Total notes count: 1')).toBeVisible();
  // CW-ASMT-007: the required information is named before Actions > Add notes is opened.
  await expect(
    page.getByText(/^Required on each contact note: Contact date, Start time, Contact purpose/),
  ).toBeVisible();
  const grid = page.getByRole('region', { name: 'Notes' });
  await expect(grid.getByText('Contact ID: CN-26-00001')).toBeVisible();
  await expect(grid.getByText('Pinned', { exact: true })).toBeVisible();
  await expect(grid.getByText('SYN Neighbour Birch')).toBeVisible();
  await expect(grid.getByText(/SYN Worker Cedar - SYN Team 6/)).toBeVisible();
  await expect(grid.getByText('Travel duration: 0 Hr(s) 25 Min(s)')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('radio', { name: 'Search' }).check();
  await page.getByLabel('Search the notes').fill('no such words');
  await expect(page.getByText('Total notes count: 0')).toBeVisible();
  await page.getByLabel('Search the notes').fill('child was well');
  await expect(page.getByText('Total notes count: 1')).toBeVisible();
  await page.getByRole('radio', { name: 'Filter' }).check();
  await expect(page.getByLabel('Contact date from')).toBeVisible();
  await page.getByRole('radio', { name: 'Sort' }).check();
  await expect(page.getByLabel('Sort by')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Reset' }).click();

  await page.getByRole('button', { name: 'Notes of contact CN-26-00001' }).click();
  const notes = page.getByRole('dialog', { name: 'Notes' });
  await expect(notes.getByText('the child was well.')).toBeVisible();
  await expectAccessible(page);
  await notes.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'History of contact CN-26-00001' }).click();
  const history = page.getByRole('dialog', { name: /History of contact/ });
  await expect(history.getByText(/Changed: Notes, Travel duration/)).toBeVisible();
  await expectAccessible(page);
  await history.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'View contact CN-26-00001' }).click();
  await expect(page.getByRole('heading', { name: 'View notes' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveAttribute('aria-readonly', 'true');
  await expectAccessible(page);
});

test('add notes: required fields, other person, rich text, save, documents and the last saved bar', async ({
  page,
}) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Add notes' }).click();
  await expect(page.getByRole('heading', { name: 'Add notes' })).toBeVisible();
  await expect(page.getByText('CPS', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // CW-ASMT-007: the message names what is missing and takes focus; each field says what it needs.
  const summary = page.getByRole('alert').filter({ hasText: /Fill in the required fields: / });
  await expect(summary).toContainText('The note was not saved');
  await expect(summary).toContainText('Contact type');
  await expect(summary).toContainText('Contact location');
  await expect(page.locator('[id$="-problems"]')).toBeFocused();
  await expect(page.getByText('Choose who the contact is about.')).toBeVisible();
  await expect(page.getByText('Choose the contact type.')).toBeVisible();
  await expect(page.getByLabel(/Contact type/)).toHaveAccessibleDescription('Choose the contact type.');
  await expectAccessible(page);

  await page.getByLabel(/Contact type/).selectOption({ index: 1 });
  await page.getByLabel(/Contact location/).selectOption('child-residence');
  await page.getByLabel(/End time/).fill('23:59');
  await page.getByLabel('Hours').fill('0');
  await page.getByLabel('Minutes').fill('30');
  const involved = page.getByRole('group', { name: /Involved persons/ });
  await involved.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Other person' }).click();
  await page.getByLabel(/Other person's name/).fill('SYN Neighbour Birch');
  await page
    .getByRole('group', { name: /Who is the subject of the contact\?/ })
    .getByRole('checkbox')
    .first()
    .check();
  await page.getByRole('radio', { name: 'Completed' }).check();
  const editor = page.getByRole('textbox', { name: 'Notes' });
  await editor.click();
  await page.getByRole('button', { name: 'Bold' }).click();
  await expect(page.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type('SYN: met the child at home.');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Contact details saved successfully!')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Edit notes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Documents on this note' })).toBeVisible();
  await expect(page.getByText(/Contact notes last saved successfully at/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Back' }).click();
});
