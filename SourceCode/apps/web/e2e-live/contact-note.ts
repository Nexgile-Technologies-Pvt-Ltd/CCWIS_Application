import { expect, type Page } from '@playwright/test';

/**
 * Increment 150 (CJAMS Add Notes): records a contact note through the Actions menu with the
 * required fields (purpose, type, location, end time, involved persons, initiated, completed,
 * subjects, notes), then goes back to the list. Names are matched from their start (the involved
 * persons show their roles after the name).
 */
export async function addContactNote(
  page: Page,
  note: {
    type: string;
    purpose?: string;
    location?: string;
    seen: readonly string[];
    subjects: readonly string[];
    completed?: boolean;
    text: string;
    extras?: readonly string[];
  },
): Promise<void> {
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Add notes' }).click();
  if (note.purpose) await page.getByRole('checkbox', { name: note.purpose, exact: true }).check();
  await page.getByLabel(/^Contact type/).selectOption(note.type);
  await page.getByLabel(/^Contact location/).selectOption(note.location ?? { index: 1 });
  // The end time: half an hour after the default start (agency time, not this machine's), not past midnight.
  const start = (await page.getByLabel(/^Start time/).inputValue()) || '12:00';
  const [h = 12, m = 0] = start.split(':').map(Number);
  const endMinutes = Math.min(h * 60 + m + 30, 23 * 60 + 59);
  const hhmm = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
  await page.getByLabel(/^End time/).fill(hhmm);
  const involved = page.getByRole('group', { name: /^Involved persons/ });
  for (const name of note.seen)
    await involved.getByRole('checkbox', { name: new RegExp(`^${name}`) }).check();
  const about = page.getByRole('group', { name: /^Who is the subject of the contact\?/ });
  for (const name of note.subjects) await about.getByRole('checkbox', { name, exact: true }).check();
  await page
    .getByRole('group', { name: /^Contact was attempted/ })
    .getByRole('radio', { name: note.completed === false ? 'Attempted' : 'Completed' })
    .check();
  for (const label of note.extras ?? []) await page.getByLabel(label).check();
  await page.getByRole('textbox', { name: 'Notes' }).click();
  await page.keyboard.type(note.text);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Contact details saved successfully!').first()).toBeVisible();
  await expect(page.getByText(/Contact notes last saved successfully at/)).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
}
