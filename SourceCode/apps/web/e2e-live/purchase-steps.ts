import { type Browser, expect, type Page } from '@playwright/test';
import { agencyDay, approveOne, caseTab, signIn } from './live-session';

/**
 * Increment 238 (OOH-42 to OOH-44): the purchase authorization request on the case's Purchases tab
 * and its routing: case supervisor (and the agency director from $1,000) in the approval queue, then
 * the finance staff's Funding approval and Payment approval sub-tabs on the Purchase payments page.
 * A level is never decided by someone who approved an earlier one, so payment approval needs a
 * second fiscal supervisor (syn.fiscalsup2, tools/seed-dev.mjs).
 */
export interface PurchaseRequest {
  readonly child: string;
  readonly vendor: string;
  readonly service: string;
  readonly dollars: number;
  readonly fiscalCategory: string;
}

/** Sends the request; returns its authorization number (PA-yy-nnnnn). */
export async function requestPurchase(page: Page, caseUrl: string, r: PurchaseRequest): Promise<string> {
  await caseTab(page, caseUrl, 'Purchases');
  const form = page.getByRole('group', { name: 'Add new purchase authorization' });
  await form.getByLabel('For', { exact: true }).selectOption({ label: r.child });
  await form.getByLabel('Vendor Name').selectOption({ label: r.vendor });
  await form.getByLabel(/^Fiscal Category Code/).selectOption(r.fiscalCategory);
  await form.getByLabel('Service type or item').fill(r.service);
  await form.getByLabel(/^Start Date/).fill(agencyDay(0));
  await form.getByLabel(/^End Date/).fill(agencyDay(-30));
  await form.getByLabel(/^\$ Cost not to exceed/).fill(String(r.dollars));
  await form.getByLabel('Justification').fill('SYN: an action of the case plan.');
  await page.getByRole('button', { name: 'Send for approval', exact: true }).click();
  const sent = page
    .getByText(/^Purchase authorization PA-\d{2}-\d{5}: Forwarded to case supervisor\.$/)
    .first();
  await expect(sent).toBeVisible();
  return /PA-\d{2}-\d{5}/.exec((await sent.textContent()) ?? '')?.[0] ?? '';
}

/** The case supervisor (and from $1,000 the agency director) approve in the approval queue. */
export async function approvePurchaseInQueue(
  browser: Browser,
  caseNumber: string,
  over1000: boolean,
): Promise<void> {
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, 'Purchase authorization \\(case supervisor\\)', caseNumber);
  // Increment 249: the handler's toast is the request's new status.
  await expect(
    sup.getByText(over1000 ? 'Forwarded to agency director' : 'Forwarded to funding approval').first(),
  ).toBeVisible();
  if (over1000)
    await approveOne(
      await signIn(browser, 'syn.director'),
      'Purchase authorization \\(agency director\\)',
      caseNumber,
    );
}

/**
 * Finance user 1 (syn.fiscalsup): Funding approval › Funding approval redirect › Send for payment
 * approval to the second fiscal supervisor. Finance user 2 (syn.fiscalsup2): Payment approval ›
 * Payment approval redirect › Payment method Check › Approve payment. Each confirms "Please confirm
 * decision : Approved".
 */
export async function approvePurchaseInFinance(browser: Browser, paNumber: string): Promise<Page> {
  const funding = await signIn(browser, 'syn.fiscalsup');
  await decideInFinance(funding, 'Funding approval', paNumber, async (decision) => {
    const to = decision.getByLabel(/^Send to \(Payment approval\)/);
    const second = to.locator('option', { hasText: 'SYN Second Fiscal Supervisor' });
    if (await second.count()) await to.selectOption((await second.first().getAttribute('value')) ?? '');
    await decision.getByRole('button', { name: 'Send for payment approval' }).click();
  });
  const payment = await signIn(browser, 'syn.fiscalsup2');
  await decideInFinance(payment, 'Payment approval', paNumber, async (decision) => {
    await decision.getByLabel('Payment method').selectOption('check');
    await decision.getByRole('button', { name: 'Approve payment' }).click();
  });
  return payment;
}

async function decideInFinance(
  page: Page,
  stage: 'Funding approval' | 'Payment approval',
  paNumber: string,
  decide: (decision: ReturnType<Page['getByRole']>) => Promise<void>,
): Promise<void> {
  await page.goto('/app/finance/purchases');
  const approvals = page.getByRole('region', { name: 'Purchase authorization approvals' });
  await approvals.getByRole('tab', { name: stage }).click();
  await approvals.getByRole('button', { name: `${stage} redirect ${paNumber}` }).click();
  await expect(
    approvals.getByRole('heading', { name: `Purchase request details · ${paNumber}` }),
  ).toBeVisible();
  const decision = approvals.getByRole('group', { name: `Decision: ${stage}` });
  await decide(decision);
  await page
    .getByRole('dialog', { name: 'Please confirm decision : Approved' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await expect(approvals.getByText(/^Decision recorded: /)).toBeVisible();
}
