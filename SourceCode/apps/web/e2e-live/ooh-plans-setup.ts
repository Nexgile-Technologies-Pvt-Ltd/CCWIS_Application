import { type Browser, expect, type Page } from '@playwright/test';
import { completeNewPerson } from './add-person';
import {
  acceptedUnsafeSafety,
  assignFromInbox,
  connectNewServiceCase,
  requestCaseConnect,
} from './case-connect-steps';
import { shot, signIn } from './live-session';
import { assignInDialog, chooseSupervisor } from './pick';
import { completeSdm } from './sdm';

/**
 * Demo validation of video 15 (second half, "Out of Home Services" parts 1–3): the Flow 1 set-up a
 * placed child needs before the ongoing work, shared by out-of-home-plans-services.live.spec.ts. A
 * CPS IR report on a youth (15) and a younger sibling (6), the safety assessment Unsafe and accepted,
 * then Case Connect and the supervisor's assignment from the inbox. The court, citizenship, removal
 * and placement steps are the existing helpers in ooh-steps.ts. Synthetic data only.
 */
export interface PlansFamily {
  readonly family: string;
  readonly youth: string;
  readonly younger: string;
  readonly parent: string;
}

export interface CpsCase {
  readonly reportUrl: string;
  readonly investigationUrl: string;
  readonly investigationNumber: string;
}

/** Birth dates: the youth is 15 (a youth transition plan from 14), the sibling 6. */
export const YOUTH_DOB = '2011-02-02';
export const YOUNGER_DOB = '2020-04-04';

/** OOH-5, OOH-6: the report, the IR decision and the accepted Unsafe safety assessment. */
export async function reportAndUnsafeSafety(browser: Browser, f: PlansFamily): Promise<CpsCase> {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  const reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('education');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('School counselor');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    [f.youth.split(' ')[0]!, YOUTH_DOB, 'Alleged victim'],
    [f.younger.split(' ')[0]!, YOUNGER_DOB, 'Alleged victim'],
    [f.parent.split(' ')[0]!, '1985-05-05', 'Alleged maltreator'],
  ] as const) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(f.family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    await completeNewPerson(page, role, dob);
    await expect(page.getByRole('button', { name: `Remove ${given} ${f.family}` })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Date of the alleged incident/).fill('2026-11-01');
  await page.getByLabel(/^Where it happened/).fill('SYN family home');
  await page
    .getByLabel('What the reporter described (required)')
    .fill('SYN narrative: the children were left alone for days without food.');
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  for (const victim of [f.youth, f.younger]) {
    await page.getByLabel('Maltreatment type').selectOption('neglect');
    await page.getByLabel('Alleged victim').selectOption({ label: victim });
    await page.getByLabel('Alleged maltreator').selectOption({ label: f.parent });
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
  await sup.getByLabel('Note to the record').fill('SYN: neglect of two children; investigation.');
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
  await acceptedUnsafeSafety(worker, sup, investigationUrl, investigationNumber, [f.youth, f.younger]);
  await shot(worker, 'ooh-plans-01-cps-unsafe');
  return { reportUrl, investigationUrl, investigationNumber };
}

/** OOH-7 to OOH-10: Case Connect; the supervisor creates the service case and assigns it. */
export async function connectAndAssign(
  browser: Browser,
  cps: CpsCase,
): Promise<{ caseUrl: string; caseNumber: string }> {
  const worker = await signIn(browser, 'syn.caseworker');
  await requestCaseConnect(worker, cps.investigationUrl);
  const sup = await signIn(browser, 'syn.supervisor');
  const connected = await connectNewServiceCase(sup, cps.investigationNumber);
  await connected.dialog.getByRole('button', { name: 'Yes, go and assign' }).click();
  await sup.waitForURL(/\/app\/home\?inbox=service/);
  await assignFromInbox(sup, connected.caseNumber);
  await sup.goto(cps.investigationUrl);
  await sup.getByRole('link', { name: `Service case ${connected.caseNumber}` }).click();
  await sup.waitForURL(/casework\/cases\//);
  const caseUrl = sup.url();
  await worker.goto(caseUrl);
  await expect(worker.getByRole('heading', { level: 1 })).toContainText(connected.caseNumber);
  await shot(sup, 'ooh-plans-02-service-case');
  return { caseUrl, caseNumber: connected.caseNumber };
}

/** The right rail's checklist item reads its state in words ("Done", "To do", …). */
export const railItem = (page: Page, card: string, item: string) =>
  page.getByRole('region', { name: card }).getByRole('listitem').filter({ hasText: item }).first();

/**
 * Steps that depend on this branch's fixes are skipped when the walk runs against a stack that does
 * not carry them yet (OOH_WALK_BEFORE_FIXES=1): the Social history tab on the Case Connect case, the
 * Removal Date on a first permanency plan, candidacy for children still at home only, and the client
 * carried from the service log into the purchase authorization.
 */
export const FIXES_STACKED = process.env['OOH_WALK_BEFORE_FIXES'] !== '1';
