import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Demo validation of the "Out of Home Services" videos (OOH-6, OOH-52): the agency's in-home safety
 * assessment with the result Unsafe, as safety-unsafe.ts records it, with two differences the loaded
 * local stack needs: the safety plan's text cells are filled before its date cells (a date change
 * re-renders the row and can drop a text cell's pending change), and when "There is a problem with
 * this form" still lists a safety plan cell on Send, that cell is filled again and the form sent
 * again. The list of missing answers is the OOH-6 check itself: it names every skipped item.
 */

function localDateTime(offsetMinutes = 0): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const localDate = (offsetDays: number) => localDateTime(offsetDays * 24 * 60).slice(0, 10);

/**
 * Grid cells save on `change`: fill, then leave the cell so the browser fires it, and give the grid
 * a moment to take the row before the next cell changes it (a quick second change starts from the
 * rows before the first one landed and drops it, on the loaded local stack).
 */
async function fillCell(cell: Locator, value: string): Promise<void> {
  await cell.fill(value);
  await cell.press('Tab');
  await cell.page().waitForTimeout(500);
}

/** The safety plan's text cells: the cell label, the column name the problem list uses, the value. */
const PLAN_TEXT: readonly (readonly [RegExp, string, string])[] = [
  [
    /^Specific DANGER INFLUENCE.*, item 1$/,
    'Specific DANGER INFLUENCE',
    'SYN: caregiver unable to keep the household member away.',
  ],
  [/^Action Required .*, item 1$/, 'Action Required', 'SYN: removal to be considered.'],
  [/^Responsible Parties, item 1$/, 'Responsible Parties', 'SYN family worker'],
];

export async function completeUnsafeSafety(page: Page, childName: string): Promise<void> {
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption('safe-c');
  await page.locator('#ca-c').selectOption({ label: childName });
  await page.getByRole('button', { name: 'ADD ANOTHER', exact: true }).first().click();
  const children = page.getByRole('table', { name: 'Children assessed' });
  await children.getByLabel('Child Name, row 1').selectOption({ label: childName });

  const influence = (n: number) => page.getByRole('group', { name: new RegExp(`^${n}\\. `) });
  await influence(1).getByRole('radio', { name: 'Yes', exact: true }).check();
  await page
    .locator('textarea[id$="-d1Comment"]')
    .fill('SYN: the caregiver did not protect the child from a household member.');
  for (let n = 2; n <= 18; n++) await influence(n).getByRole('radio', { name: 'No', exact: true }).check();

  const plan = page.getByRole('table', { name: 'Safety plan', exact: true });
  for (const [label, , value] of PLAN_TEXT) await fillCell(plan.getByLabel(label), value);
  await plan.getByLabel('Date to be completed, item 1').fill(localDate(7));
  await page.waitForTimeout(500);
  await plan.getByLabel('Re-evaluation Date, item 1').fill(localDate(14));
  await page.waitForTimeout(500);
  const signers = page.getByRole('table', { name: 'Signatures', exact: true });
  if ((await signers.getByLabel('Refuse to Sign, row 1').count()) === 0)
    await page.getByRole('button', { name: '+ ADD ANOTHER', exact: true }).click();
  await fillCell(signers.getByLabel('Name, row 1'), 'SYN Caregiver');
  await signers.getByLabel('Refuse to Sign, row 1').check();
  await page.getByLabel('Danger cannot be addressed via Safety Plan').check();
  const decision = page.getByRole('group', { name: 'Danger Influences Identified:' });
  await expect(decision.getByRole('radio', { name: 'Child Is Unsafe' })).toBeChecked();
  await page.getByRole('textbox', { name: /^Safety Assessment Completion Date Time/ }).fill(localDateTime());

  const sent = page.getByText('Assessment sent to the supervisor. Result: unsafe.');
  const problem = page.getByRole('alert').filter({ hasText: 'There is a problem with this form' });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByRole('button', { name: 'Send to the supervisor' }).click();
    await expect(sent.or(problem).first()).toBeVisible();
    if (await sent.isVisible()) return;
    // OOH-6: every missing answer is listed; a safety plan cell that lost its change is filled again.
    const links = await problem.getByRole('link').allTextContents();
    for (const [label, column, value] of PLAN_TEXT)
      if (links.some((l) => l.includes(column))) await fillCell(plan.getByLabel(label), value);
  }
  await expect(sent).toBeVisible();
}
