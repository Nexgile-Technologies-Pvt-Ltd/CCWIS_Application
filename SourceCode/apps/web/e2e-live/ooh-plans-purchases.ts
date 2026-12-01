import { type Browser, expect, type Page } from '@playwright/test';
import { agencyDay, caseTab, isoDay } from './live-session';
import type { PlansCase } from './ooh-plans-services';
import { FIXES_STACKED } from './ooh-plans-setup';
import { pickWorker } from './pick';
import { approvePurchaseInFinance, approvePurchaseInQueue } from './purchase-steps';

/**
 * OOH-41 to OOH-44, B13: a vendor service (search, Select, program, frequency, duration, estimated
 * dates), its Authorization link opening Add new purchase authorization with the client carried
 * over, Send for approval → "Forwarded to case supervisor", then the two routing chains: under
 * $1,000 (supervisor → funding → payment) and from $1,000 (supervisor → director → funding → payment).
 * Returns the authorization numbers.
 */
export async function serviceLogAndPurchases(
  browser: Browser,
  page: Page,
  c: PlansCase,
  provider: string,
  vendor: string,
): Promise<string[]> {
  await caseTab(page, c.caseUrl, 'Service log');
  await page.getByRole('group', { name: 'Services' }).getByLabel('Vendor services (paid)').check();
  await page.getByRole('button', { name: 'New service' }).click();
  const search = page.getByRole('group', { name: 'Search provider' });
  await search.getByLabel('Provider name').fill(provider);
  await search.getByRole('button', { name: 'Search' }).click();
  await page
    .getByRole('button', { name: `Select ${provider}` })
    .first()
    .click();
  await expect(page.locator('p', { has: page.getByText('Selected provider:') })).toContainText(provider);
  await page.locator('#sl-type').selectOption('counseling');
  await pickWorker(page.locator('#sl-prog'), c.youth);
  // Date referred is automatic (today).
  await expect(page.getByText(/Date referred/i).first()).toBeVisible();
  // B13: Frequency and Duration are required with their messages.
  await page.getByLabel(/^Estimated Begin Date/).fill(isoDay(1));
  await page.getByLabel(/^Estimated End Date/).fill(isoDay(60));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Please enter valid Frequency.').first()).toBeVisible();
  await page.getByLabel(/^Frequency/).fill('Weekly');
  await page.getByLabel(/^Duration/).fill('One hour');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Service added.').first()).toBeVisible();
  const log = page.getByRole('region', { name: 'Service log' });
  await expect(log.getByRole('row').filter({ hasText: provider })).toContainText('Counseling');
  // OOH-41: an overlapping second service of the same type for the same client is refused.
  await page.getByRole('button', { name: 'New service' }).click();
  await search.getByLabel('Provider name').fill(provider);
  await search.getByRole('button', { name: 'Search' }).click();
  await page
    .getByRole('button', { name: `Select ${provider}` })
    .first()
    .click();
  await page.locator('#sl-type').selectOption('counseling');
  await pickWorker(page.locator('#sl-prog'), c.youth);
  await page.getByLabel(/^Frequency/).fill('Weekly');
  await page.getByLabel(/^Duration/).fill('One hour');
  await page.getByLabel(/^Estimated Begin Date/).fill(isoDay(10));
  await page.getByLabel(/^Estimated End Date/).fill(isoDay(20));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: /overlap/i })
      .first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();

  const numbers: string[] = [];
  for (const [dollars, over] of [
    [450, false],
    [1200, true],
  ] as const) {
    await caseTab(page, c.caseUrl, 'Service log');
    await page.getByRole('group', { name: 'Services' }).getByLabel('Vendor services (paid)').check();
    await page
      .getByRole('button', { name: /^Request a purchase/ })
      .first()
      .click();
    const form = page.getByRole('group', { name: 'Add new purchase authorization' });
    await expect(form).toBeVisible();
    // OOH-42: the Authorization link carries the client (and the vendor when it is linked).
    if (FIXES_STACKED)
      await expect(form.getByLabel('For', { exact: true }).locator('option:checked')).toHaveText(c.youth);
    else await form.getByLabel('For', { exact: true }).selectOption({ label: c.youth });
    await form.getByLabel('Vendor Name').selectOption({ label: vendor });
    await expect(form.getByText(/^SYN-/).first()).toBeVisible();
    await form.getByLabel(/^Fiscal Category Code/).selectOption('child-care');
    await form.getByLabel(/^Start Date/).fill(agencyDay(0));
    await form.getByLabel(/^End Date/).fill(agencyDay(-30));
    await form.getByLabel(/^\$ Cost not to exceed/).fill(String(dollars));
    await form.getByLabel('Justification').fill('SYN: counseling the service plan names.');
    await expect(form.getByLabel('Note to the case supervisor')).not.toHaveValue('');
    await page.getByRole('button', { name: 'Send for approval', exact: true }).click();
    const sent = page
      .getByText(/^Purchase authorization PA-\d{2}-\d{5}: Forwarded to case supervisor\.$/)
      .first();
    await expect(sent).toBeVisible();
    const pa = /PA-\d{2}-\d{5}/.exec((await sent.textContent()) ?? '')?.[0] ?? '';
    numbers.push(pa);
    // OOH-43, OOH-44: the chain, then funding and payment approval; the status ends Approved.
    await approvePurchaseInQueue(browser, c.caseNumber, over);
    await approvePurchaseInFinance(browser, pa);
    await caseTab(page, c.caseUrl, 'Purchases');
    const grid = page.getByRole('region', { name: 'Purchase authorizations' });
    await expect(grid.getByRole('row').filter({ hasText: pa })).toContainText('Approved');
  }
  await caseTab(page, c.caseUrl, 'Service log');
  await page.getByRole('group', { name: 'Services' }).getByLabel('Vendor services (paid)').check();
  await expect(log.getByRole('row').filter({ hasText: provider }).first()).toContainText(numbers[0]!);
  return numbers;
}
