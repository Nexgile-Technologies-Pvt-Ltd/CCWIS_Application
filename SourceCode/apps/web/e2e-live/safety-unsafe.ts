import { expect, type Locator, type Page } from '@playwright/test';

/** A local date-time for a `datetime-local` input (YYYY-MM-DDTHH:mm), minutes from now. */
function localDateTime(offsetMinutes = 0): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A local date for a `date` input (YYYY-MM-DD), days from today. */
const localDate = (offsetDays: number) => localDateTime(offsetDays * 24 * 60).slice(0, 10);

/** Grid cells save on `change`: fill, then leave the cell so the browser fires it. */
async function fillCell(cell: Locator, value: string): Promise<void> {
  await cell.fill(value);
  await cell.press('Tab');
}

/**
 * Increment 226 (OOH-D-8, OOH-D-9) walk helper: the family worker completes the agency's in-home
 * safety assessment (catalogue template `safe-c`, title "Safety Assessment"; new instances use the
 * increment 211c form `assessment.safety-in-home`) for one child on a service case, with an
 * UNSAFE result, and sends it to the supervisor.
 *
 * Precondition: `page` is signed in as syn.caseworker on the service case page
 * (/app/casework/cases/:id) of an in-home case; `childName` is the child's name as the case's
 * person pickers show it (e.g. `Jamie <family>`).
 *
 * The result is worked out on the server by `assessment.safe-c-decision` (template result `safe-c`,
 * apps/api/src/modules/workflow/internal/assessment-results.ts): influence 1 is answered Yes, every
 * other influence No, the only signer refuses to sign (plan not signed by all parties: rule
 * `no-plan`) and "Danger cannot be addressed via Safety Plan" is ticked (rule `cannot-address`), so
 * the stored result is exactly `unsafe`, which `casework.safety-recommendation` maps to Unsafe.
 *
 * Approval: the template needs supervisor approval (it is not `noApproval`), and the child counts
 * as unsafe only once it is approved: CaseSafety (apps/api/src/modules/casework/internal/
 * case-safety.ts) reads the case's `approved` or `completed` safety assessments only. The approval
 * queue item is titled `Safety Assessment · <case number>` (e.g. `Safety Assessment · SVC-26-00012`;
 * case-assessment-review.ts `${label} · ${row.caseNumber}`), so a supervisor approves it in
 * /app/work/approvals with the button `Approve Safety Assessment · SVC-..`.
 */
export async function completeUnsafeSafetyAssessment(page: Page, childName: string): Promise<void> {
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption('safe-c');
  await page.locator('#ca-c').selectOption({ label: childName });

  // Header: the child assessed (the grid starts empty; its add button is the first "ADD ANOTHER").
  await page.getByRole('button', { name: 'ADD ANOTHER', exact: true }).first().click();
  const children = page.getByRole('table', { name: 'Children assessed' });
  await children.getByLabel('Child Name, row 1').selectOption({ label: childName });

  // Section IV: influence 1 Yes (with its comment), 2 to 18 No.
  const influence = (n: number) => page.getByRole('group', { name: new RegExp(`^${n}\\. `) });
  await influence(1).getByRole('radio', { name: 'Yes', exact: true }).check();
  await page
    .locator('textarea[id$="-d1Comment"]')
    .fill('SYN: the caregiver did not protect the child from a household member.');
  for (let n = 2; n <= 18; n++) await influence(n).getByRole('radio', { name: 'No', exact: true }).check();

  // Section VI: the safety plan row for influence 1, and the only signer refusing to sign.
  const plan = page.getByRole('table', { name: 'Safety plan', exact: true });
  await fillCell(
    plan.getByLabel(/^Specific DANGER INFLUENCE.*, item 1$/),
    'SYN: caregiver unable to keep the household member away.',
  );
  await fillCell(plan.getByLabel(/^Action Required .*, item 1$/), 'SYN: removal to be considered.');
  await plan.getByLabel('Date to be completed, item 1').fill(localDate(7));
  await fillCell(plan.getByLabel('Responsible Parties, item 1'), 'SYN family worker');
  await plan.getByLabel('Re-evaluation Date, item 1').fill(localDate(14));
  const signers = page.getByRole('table', { name: 'Signatures', exact: true });
  if ((await signers.getByLabel('Refuse to Sign, row 1').count()) === 0)
    await page.getByRole('button', { name: '+ ADD ANOTHER', exact: true }).click();
  await fillCell(signers.getByLabel('Name, row 1'), 'SYN Caregiver');
  await signers.getByLabel('Refuse to Sign, row 1').check();
  await page.getByLabel('Danger cannot be addressed via Safety Plan').check();
  const decision = page.getByRole('group', { name: 'Danger Influences Identified:' });
  await expect(decision.getByRole('radio', { name: 'Child Is Unsafe' })).toBeChecked();

  // Sign-off: the completion date-time (the initiated date-time is prefilled with now).
  await page.getByRole('textbox', { name: /^Safety Assessment Completion Date Time/ }).fill(localDateTime());

  await page.getByRole('button', { name: 'Send to the supervisor' }).click();
  await expect(page.getByText('Assessment sent to the supervisor. Result: unsafe.')).toBeVisible();
}
