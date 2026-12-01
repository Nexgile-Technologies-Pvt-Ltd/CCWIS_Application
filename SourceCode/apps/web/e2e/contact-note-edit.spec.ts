import { expect, test } from '@playwright/test';
import { CONTACTS_IN_CARE } from './fixtures-contacts';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 150 (CJAMS contact notes): the author edits a saved note, presses Save and then Back
 * at once. Back waits for the save still running, so the list reloads; the Notes dialog opened
 * straight away shows the edited note once the reload arrives (it follows the note by id, not the
 * copy on screen when the button was pressed). Synthetic data.
 */
const [first, ...rest] = CONTACTS_IN_CARE.contacts;
const EDITED = 'SYN: the child showed their room and talked about school. SYN: and the new school.';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('Back right after Save of an edited note: the list reloads and the Notes dialog shows the edit', async ({
  page,
}) => {
  await mockApi(page);
  let saved = false;
  const base = `**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/contacts`;
  await page.route(base, async (route) => {
    if (route.request().method() !== 'GET' || !saved) return route.fallback();
    // The reload after the save is slow: the dialog opens before it arrives.
    await wait(1500);
    const edited = { ...first, narrative: EDITED, version: 1 };
    await route.fulfill({ json: { ...CONTACTS_IN_CARE, contacts: [edited, ...rest] } });
  });
  let body: { narrative?: string } = {};
  let ifMatch: string | undefined;
  await page.route(`${base}/${first?.id}`, async (route) => {
    body = route.request().postDataJSON();
    ifMatch = route.request().headers()['if-match'];
    // A slow save: Back is pressed while it runs.
    await wait(1000);
    saved = true;
    await route.fulfill({ json: { id: first?.id, version: 1, updatedAt: new Date().toISOString() } });
  });

  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Contacts' }).click();
  await page.getByRole('button', { name: `Edit contact ${first?.contactId}` }).click();
  await page.getByRole('textbox', { name: 'Notes' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' SYN: and the new school.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: `Notes of contact ${first?.contactId}` }).click();
  await expect(page.getByRole('dialog', { name: 'Notes' }).getByText(/and the new school/)).toBeVisible();
  expect(body.narrative).toBe(EDITED);
  expect(ifMatch).toBeTruthy();
});
