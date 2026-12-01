import { type Browser, expect, type Locator, type Page } from '@playwright/test';
import { completeNewPerson } from './add-person';
import { signIn } from './live-session';
import { assignInDialog, chooseSupervisor } from './pick';
import { completeSdm } from './sdm';

/**
 * Video 9 (Assessments, parts 1–3) live walk helpers: a CPS IR report screened in to a CPS case
 * the worker accepts, and the steps every assessment form shares (stepper Next, the approval queue
 * Return, the record's PDF download). Synthetic data only.
 */
export interface CpsCase {
  readonly investigationUrl: string;
  readonly investigationNumber: string;
}

/** The intake worker's CPS IR report on a youth, a younger child and a parent; the supervisor screens it in. */
export async function cpsCaseFor(
  browser: Browser,
  family: string,
  people: readonly (readonly [given: string, dob: string, role: string])[],
): Promise<CpsCase> {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  const reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('education');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('School counsellor');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of people) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    await completeNewPerson(page, role, dob);
    await expect(page.getByRole('button', { name: `Remove ${given} ${family}` })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Date of the alleged incident/).fill('2026-11-01');
  await page.getByLabel(/^Where it happened/).fill('SYN family home');
  await page
    .getByLabel('What the reporter described (required)')
    .fill('SYN narrative: the children were left without supervision overnight.');
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  const parent = people.find((p) => p[2] === 'Alleged maltreator');
  for (const [given] of people.filter((p) => p[2] === 'Alleged victim')) {
    await page.getByLabel('Maltreatment type').selectOption('neglect');
    await page.getByLabel('Alleged victim').selectOption({ label: `${given} ${family}` });
    await page.getByLabel('Alleged maltreator').selectOption({ label: `${parent?.[0]} ${family}` });
    await page.getByRole('button', { name: 'Add allegation' }).click();
    await expect(page.getByText('Allegation added.')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Inadequate supervision');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();

  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(reportUrl);
  await sup.getByLabel('Pathway').selectOption('ir');
  await sup.getByLabel('Note to the record').fill('SYN: neglect; investigation.');
  await sup.getByRole('button', { name: 'Record decision' }).click();
  await assignInDialog(sup);
  await sup.getByRole('button', { name: 'Open the case' }).click();
  await sup.waitForURL(/investigation\/cases\//);
  const investigationUrl = sup.url();
  const investigationNumber =
    /CPS-\d{2}-\d{5}/.exec(
      (await sup
        .getByText(/^Case CPS-/)
        .first()
        .textContent()) ?? '',
    )?.[0] ?? '';
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(investigationUrl);
  await worker.getByRole('button', { name: 'Accept the case' }).click();
  await expect(worker.getByText(/^Case accepted\./)).toBeVisible();
  return { investigationUrl, investigationNumber };
}

/** A stepper form's step: the step menu button by its label. */
export async function step(page: Page, label: string | RegExp): Promise<void> {
  await page.getByRole('navigation', { name: /steps/i }).getByRole('button', { name: label }).first().click();
}

/** A radio group (fieldset legend) answered by its option label. */
export async function answer(scope: Page | Locator, group: string | RegExp, option: string): Promise<void> {
  await scope.getByRole('group', { name: group }).getByRole('radio', { name: option, exact: true }).check();
}

/**
 * The approval queue's Return (increment 249 wording "Return", "Reject" or "Return to worker"):
 * the comment is required, then the confirmation.
 */
export async function returnOne(page: Page, title: string, search: string, comment: string): Promise<void> {
  await page.goto('/app/work/approvals');
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill(search);
  // Since the 2026-11-06 mockups, Return sits in the row's "More actions" menu.
  // `title` arrives regex-escaped (as the Return pattern below needs), so match by RegExp too.
  const more = page.getByRole('button', { name: new RegExp(`^More actions: ${title} · ${search}$`) });
  await expect(more).toHaveCount(1);
  await more.click();
  const button = page.getByRole('button', {
    name: new RegExp(`^(Return|Reject|Return to worker) ${title} · ${search}$`),
  });
  await expect(button).toHaveCount(1);
  await button.click();
  const dialog = page.getByRole('dialog', { name: /^Please confirm decision : (Rejected|Returned)/ });
  await dialog.getByRole('textbox').first().fill(comment);
  await dialog.getByRole('button', { name: /^(Return|Reject)/ }).click();
  await expect(more).toHaveCount(0);
}

/** A6/A-5 (increment 223): Download file saves the server-generated PDF of the open record. */
export async function downloadPdf(page: Page, title: string): Promise<string> {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: `Download file ${title}` }).click();
  const file = await pending;
  const name = file.suggestedFilename();
  expect(name).toMatch(/\.pdf$/);
  const path = await file.path();
  const { readFileSync } = await import('node:fs');
  expect(readFileSync(path).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByText(`Downloaded ${name}.`)).toBeVisible();
  return name;
}
