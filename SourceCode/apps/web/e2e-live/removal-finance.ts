import { type Browser, expect, type Page } from '@playwright/test';
import { approveOne, shot, signIn } from './live-session';
import { goByMainNav } from './nav';
import { clearOpenRuns, paymentMonth, type RemovalWalk, showMonth } from './removal-walk';

/**
 * Increment 232: the removal walk's finance steps (vendors, IV-E, payment runs), split out of
 * removal.live.spec.ts. Synthetic data only.
 */

/** vendors: registered, approved, numbered and the tax id revealed to the fiscal supervisor (increment 71). */
export async function registerVendor(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family } = w;
  const fin = await signIn(browser, 'syn.finworker');
  await fin.goto('/app/finance/vendors');
  const tin = String(Math.floor(100_000_000 + Math.random() * 899_999_999));
  const form = fin.getByRole('group', { name: 'Register a vendor' });
  await form.getByLabel('Legal name').fill(`SYN Tutoring ${family} LLC`);
  await form.getByLabel('Tax id (9 digits)').fill(tin);
  await form.getByLabel('Address').fill('SYN 5 Oak Ave, Demo County');
  await form.getByRole('button', { name: 'Register the vendor' }).click();
  await expect(fin.getByText('Vendor registered.')).toBeVisible();
  await fin.getByRole('button', { name: `Send to the fiscal supervisor SYN Tutoring ${family} LLC` }).click();
  await expect(fin.getByText('Vendor sent to the fiscal supervisor.')).toBeVisible();
  const sup = await signIn(browser, 'syn.fiscalsup');
  await approveOne(sup, 'Vendor registration', `SYN Tutoring ${family} LLC`);
  await fin.reload();
  const card = fin
    .locator('section')
    .filter({ has: fin.getByRole('heading', { name: `SYN Tutoring ${family} LLC` }) });
  await card.getByLabel('Statewide vendor number').fill(`SYN-${family}`);
  await card.getByRole('button', { name: /^Record the number/ }).click();
  await expect(fin.getByText(`SYN Tutoring ${family} LLC is active.`)).toBeVisible();
  await sup.goto('/app/finance/vendors');
  const supCard = sup
    .locator('section')
    .filter({ has: sup.getByRole('heading', { name: `SYN Tutoring ${family} LLC` }) });
  await expect(supCard.getByText(`•••-••-${tin.slice(-4)}`)).toBeVisible();
  await supCard.getByRole('button', { name: /^Show the tax id/ }).click();
  await expect(supCard.getByText(tin)).toBeVisible();
  await shot(sup, 'vendors-01-active');
}

/** IV-E: the IV-E supervisor assigns; the specialist determines and sends; the supervisor approves. */
export async function iveDetermination(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family } = w;
  const sup = await signIn(browser, 'syn.ivesup');
  await goByMainNav(sup, 'IV-E eligibility');
  await sup.getByRole('link', { name: `Rowan ${family}` }).click();
  await sup.waitForURL(/eligibility\/determinations\//);
  const url = sup.url();
  await sup.locator('#as-w').selectOption({ label: 'SYN IV-E Specialist' });
  await sup.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(sup.getByText('Specialist assigned.')).toBeVisible();
  const spec = await signIn(browser, 'syn.ivespec');
  await spec.goto(url);
  // Increment 170 (CJAMS FD 11): worksheet v3; the agency's responsibility and every Supporting
  // Document field are required.
  await spec
    .getByRole('group', { name: /^Is IV-E agency responsible for placement and care\?/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  for (const what of ['Citizenship', 'Age', 'Asset Information', 'SSI/SSA Information'])
    await spec.getByLabel(`${what}: How verified? (required)`).fill('SYN: document in the IV-E record');
  await spec
    .getByRole('group', { name: /^Does the IV-E case\/record contain financial information/ })
    .getByRole('radio', { name: 'Yes', exact: true })
    .check();
  await spec.getByLabel('How Verified? (required)', { exact: true }).fill('SYN: income statements on file');
  await spec.getByRole('button', { name: 'Save and confirm' }).click();
  await expect(spec.getByText('Worksheet saved. Determine eligibility again.')).toBeVisible();
  await spec.getByRole('button', { name: 'Determine eligibility' }).click();
  await expect(spec.getByText('Determination complete.')).toBeVisible();
  // The court found no reasonable efforts to prevent removal in this walk, so the child is not eligible.
  await expect(
    spec.getByRole('cell', { name: /The court found no reasonable efforts to prevent removal/ }),
  ).toBeVisible();
  // Increment 170 (FD 11 img17, img43): narrative, the drawn signature and the date to send.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const sign = async (page: Page, region: string, who: string) => {
    const section = page.getByRole('region', { name: region });
    const pad = section.getByRole('img', { name: `${who} signature drawing area` });
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    if (box) {
      await page.mouse.move(box.x + 20, box.y + 40);
      await page.mouse.down();
      await page.mouse.move(box.x + 120, box.y + 60);
      await page.mouse.up();
    }
    await section.getByLabel('Date (required)').fill(today);
    return section;
  };
  const send = await sign(spec, 'Send to the IV-E supervisor', 'IV-E Specialist');
  await send
    .getByLabel('IV-E Specialist narrative (required)')
    .fill('SYN: worksheet confirmed from the case and court records.');
  await send.getByRole('button', { name: 'Send for approval' }).click();
  await expect(spec.getByText('Determination sent to the IV-E supervisor.')).toBeVisible();
  await shot(spec, 'ive-01-determined');
  // The approval inbox alone no longer approves: the IV-E supervisor signs on the determination.
  await sup.goto(url);
  const review = await sign(sup, 'IV-E supervisor review', 'IV-E Supervisor');
  await review.getByLabel('Comments').fill('SYN: reviewed.');
  await review.getByRole('button', { name: 'Approve' }).click();
  await expect(sup.getByText('Determination is APPROVED.')).toBeVisible();
}

/** payments: the worker validates the placement month; finance builds the run; the fiscal supervisor approves. */
export async function paymentRuns(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseNumber } = w;
  const fin = await signIn(browser, 'syn.finworker');
  await goByMainNav(fin, 'Payments');
  const month = paymentMonth();
  await showMonth(fin, month);
  await fin.getByRole('button', { name: "Add the month's placements" }).click();
  await expect(fin.getByText(/added for validation/)).toBeVisible();
  const worker = await signIn(browser, 'syn.caseworker');
  await goByMainNav(worker, 'Payments');
  await showMonth(worker, month);
  // Increment 82: the validations are a paged grid; find this family's months with the search.
  await worker.getByRole('searchbox', { name: 'Search Placement validations' }).fill(`Rowan ${family}`);
  const buttons = worker.getByRole('button', { name: new RegExp(`^Validate Rowan ${family}`) });
  await expect(buttons.first()).toBeVisible();
  for (let left = await buttons.count(); left > 0; left--) {
    await buttons.first().click();
    await expect(
      worker.getByText(new RegExp(`Rowan ${family}: (month validated|exceptions found)`)),
    ).toBeVisible();
    // The notice shows before the list reloads (increment 97): wait until the buttons are usable again.
    await expect
      .poll(async () => (await buttons.count()) === 0 || (await buttons.first().isEnabled()))
      .toBe(true);
  }
  await shot(worker, 'payments-01-validated');
  await fin.reload();
  await clearOpenRuns(fin, 'Maintenance');
  await fin.goto('/app/finance');
  await showMonth(fin, month);
  await fin.getByRole('button', { name: 'Create the payment run' }).click();
  await expect(fin.getByText('Payment run created.')).toBeVisible();
  // Open the new draft run, not an older (cancelled) run of the same month.
  await fin
    .getByRole('row')
    .filter({ hasText: 'Maintenance' })
    .filter({ hasText: 'Draft' })
    .getByRole('link', { name: month })
    .first()
    .click();
  await fin.getByRole('button', { name: 'Send to the fiscal supervisor' }).click();
  await expect(fin.getByText('Run sent to the fiscal supervisor.')).toBeVisible();
  await shot(fin, 'payments-02-run');
  const sup = await signIn(browser, 'syn.fiscalsup');
  await approveOne(sup, 'Maintenance run', month);
  // Q48-2 (increment 59): a recovery of one day from the approved board payment.
  await fin.goto('/app/finance/maintenance');
  // Increment 186 (S1 Fin012): the search by payment month, Provider ID and Client ID; per payee.
  const searchBoard = fin.getByRole('search', { name: 'Maintenance payments' });
  await searchBoard.getByLabel('Payment month').fill(month);
  await searchBoard.getByRole('button', { name: 'Search' }).click();
  const board = fin
    .locator('section')
    .filter({ has: fin.getByRole('heading', { level: 3, name: new RegExp(`Rowan ${family}$`) }) })
    .last();
  await board.getByLabel('Kind').selectOption('recovery');
  await board.getByLabel('Amount (dollars)').fill('1');
  await board.getByLabel('Reason').selectOption('days');
  await board.getByLabel('Note').fill(`SYN: Rowan ${family} left a day early`);
  await board.getByRole('button', { name: 'Send to the fiscal supervisor' }).click();
  await expect(fin.getByText('Adjustment sent to the fiscal supervisor.')).toBeVisible();
  await sup.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(`Rowan ${family} left a day early`);
  // Mockups 2026-11-06: All pending is a table again (rows), like the grid tabs.
  const item = sup.getByRole('row').filter({ hasText: `Rowan ${family} left a day early` });
  await item.getByRole('button', { name: /^Approve Maintenance recovery/ }).click();
  await sup.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(item).toHaveCount(0);
  await searchBoard.getByRole('button', { name: 'Search' }).click();
  await expect(board.getByText('Approved, waiting for the maintenance run')).toBeVisible();
  await shot(fin, 'payments-02b-maintenance-recovery');
  // Q48-1 (increment 60): a manual receivable, approved by the fiscal supervisor, then a receipt.
  await fin.goto('/app/finance/receivables');
  const ar = fin.getByRole('group', { name: 'New receivable' });
  await ar.getByLabel('Provider').selectOption({ label: 'SYN Foster Home Birch' });
  // Increment 187 (FD 14 image 14, FIN-AR-12): the coded reason is the receivable type; Reason* is text.
  await ar.getByLabel('Receivable type').selectOption('overpayment');
  await ar.getByLabel('Amount owed (dollars)').fill('20');
  await ar.getByLabel('Reason').fill(`SYN: overpaid for Rowan ${family}`);
  // Increment 169 (FD 14 image 14): Collection Status* (the original payment stays optional).
  await ar.getByLabel('Collection status').selectOption('ar-balance-notice');
  // Increment 168 (S1 r133-134): the finance worker picks the finance supervisor.
  await ar.getByLabel('Send to (finance supervisor)').selectOption({ index: 1 });
  await ar.getByRole('button', { name: 'Send for approval' }).click();
  await expect(fin.getByText('Receivable sent to the finance supervisor.')).toBeVisible();
  await sup.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(`overpaid for Rowan ${family}`);
  const arItem = sup.getByRole('row').filter({ hasText: `overpaid for Rowan ${family}` });
  await arItem.getByRole('button', { name: /^Approve Receivable/ }).click();
  await sup.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(arItem).toHaveCount(0);
  await fin.reload();
  const opened = fin
    .locator('section')
    .filter({ hasText: `overpaid for Rowan ${family}` })
    .first();
  await expect(
    opened.getByRole('heading', { name: /^AR-\d{2}-\d{5} · SYN Foster Home Birch$/ }),
  ).toBeVisible();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  await opened.getByLabel('Amount (dollars)').fill('20');
  await opened.getByLabel('Received on').fill(today);
  await opened.getByLabel('Method').selectOption('check');
  // Increment 169 (S1 r165): Payment Type*.
  await opened.getByLabel('Payment type').selectOption('foster-care');
  await opened.getByRole('button', { name: 'Record the receipt' }).click();
  await expect(fin.getByText('Receipt recorded.')).toBeVisible();
  await expect(opened.getByText(/Collected/)).toBeVisible();
  await shot(fin, 'payments-02c-receivable');
  // Increment 273 (ADR-014; increment 285 retired the assistance run): the month's subsidy run pays
  // the approved guardianship and adoption rate periods (none on this walk's case), approved by the
  // fiscal supervisor like the other runs.
  await fin.goto('/app/finance');
  await clearOpenRuns(fin, 'Subsidy (guardianship and adoption)');
  await fin.goto('/app/finance');
  // The subsidy, vendor and ancillary runs use the page's month.
  const current = await fin.locator('#month').inputValue();
  await fin.getByRole('button', { name: 'Create the subsidy run' }).click();
  await expect(fin.getByText('Subsidy run created.')).toBeVisible();
  await fin
    .getByRole('row')
    .filter({ hasText: 'Subsidy (guardianship and adoption)' })
    .filter({ hasText: 'Draft' })
    .getByRole('link')
    .first()
    .click();
  await expect(fin.getByRole('heading', { name: 'Subsidy payments' })).toBeVisible();
  await fin.getByRole('button', { name: 'Send to the fiscal supervisor' }).click();
  await expect(fin.getByText('Run sent to the fiscal supervisor.')).toBeVisible();
  await shot(fin, 'payments-03-subsidy-run');
  await approveOne(sup, 'Subsidy run', current);
  // Increment 46 (flow pa-payment-approval): the vendor's invoice against the purchase authorization,
  // approved by the fiscal supervisor and paid in the vendor run.
  await fin.goto('/app/finance/purchases');
  const pa = fin
    .locator('section')
    .filter({ has: fin.getByRole('heading', { name: `${w.paNumber} · SYN Tutoring ${family} LLC` }) });
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  // Increment 72: the invoice is paid to the vendor registered and activated earlier in the walk.
  await pa.getByLabel('Vendor paid').selectOption({ label: `SYN Tutoring ${family} LLC (SYN-${family})` });
  await pa.getByLabel('Invoice number').fill(`SYN-${family}`);
  await pa.getByLabel('Invoice date').fill(day);
  await pa.getByLabel('Service delivered on').fill(day);
  // Increment 186 (FD 14 image 15): the payment's Actual Cost.
  await pa.getByLabel('Actual cost (dollars)').fill('1000');
  // Increment 168 (FD 14 image 8): Payment Method*.
  await pa.getByLabel('Payment method').selectOption('check');
  await pa.getByRole('button', { name: 'Send to the fiscal supervisor' }).click();
  await expect(fin.getByText('Invoice sent to the fiscal supervisor.')).toBeVisible({ timeout: 20_000 });
  await expect(pa.getByText('$1,500.00')).toBeVisible();
  // Q46-1 (increment 54): $1,000 needs the fiscal supervisor, then the program manager.
  await approveOne(sup, 'Purchase payment \\(fiscal supervisor\\)', w.paNumber);
  await approveOne(
    await signIn(browser, 'syn.director'),
    'Purchase payment \\(program manager\\)',
    w.paNumber,
  );
  await fin.goto('/app/finance');
  await clearOpenRuns(fin, 'Vendor (purchase authorizations)');
  await fin.goto('/app/finance');
  await fin.getByRole('button', { name: 'Create the vendor run' }).click();
  await expect(fin.getByText('Vendor run created.')).toBeVisible();
  await fin
    .getByRole('row')
    .filter({ hasText: 'Vendor (purchase authorizations)' })
    .filter({ hasText: 'Draft' })
    .getByRole('link')
    .first()
    .click();
  await expect(fin.getByRole('cell', { name: `SYN-${family}` })).toBeVisible();
  await fin.getByRole('button', { name: 'Send to the fiscal supervisor' }).click();
  await expect(fin.getByText('Run sent to the fiscal supervisor.')).toBeVisible();
  await approveOne(sup, 'Vendor run', current);
  await fin.goto('/app/finance/purchases');
  await expect(pa.getByRole('cell', { name: /Paid$/ })).toBeVisible();
  await shot(fin, 'payments-04-purchase-paid');
  // Increment 47: the ancillary run pays the approved provider expense.
  await fin.goto('/app/finance');
  await clearOpenRuns(fin, 'Ancillary (provider expenses)');
  await fin.goto('/app/finance');
  await fin.getByRole('button', { name: 'Create the ancillary run' }).click();
  await expect(fin.getByText('Ancillary run created.')).toBeVisible();
  await fin
    .getByRole('row')
    .filter({ hasText: 'Ancillary (provider expenses)' })
    .filter({ hasText: 'Draft' })
    .getByRole('link')
    .first()
    .click();
  await expect(fin.getByRole('cell', { name: 'Clothing allowance' }).first()).toBeVisible();
  await fin.getByRole('button', { name: 'Send to the fiscal supervisor' }).click();
  await expect(fin.getByText('Run sent to the fiscal supervisor.')).toBeVisible();
  await approveOne(sup, 'Ancillary run', current);
  // Increment 48: a recovery against the paid expense, settled in the next ancillary run.
  await fin.goto('/app/finance/ancillary');
  const paidExpense = fin.locator('section').filter({ hasText: caseNumber }).first();
  const heading = (await paidExpense.getByRole('heading', { level: 2 }).textContent())?.trim() ?? '';
  const provider = heading.split(' · ')[0] ?? '';
  await paidExpense.getByLabel('Kind').selectOption('recovery');
  // Increment 168 (S1 r112-113): not more than 15% of the $150 paid; the CJAMS reasons; the supervisor.
  await paidExpense.getByLabel('Amount (dollars)').fill('20');
  await paidExpense.getByLabel('Reason').selectOption('error-correction');
  await paidExpense.getByLabel('Note').fill('SYN: receipts came to less than the cap.');
  await paidExpense.getByLabel('Send to (finance supervisor)').selectOption({ index: 1 });
  await paidExpense.getByRole('button', { name: 'Send for approval' }).click();
  await expect(fin.getByText('Adjustment sent to the finance supervisor.')).toBeVisible();
  await approveOne(sup, 'Ancillary recovery', provider);
  await fin.goto('/app/finance');
  await clearOpenRuns(fin, 'Ancillary (provider expenses)');
  await fin.goto('/app/finance');
  await fin.getByRole('button', { name: 'Create the ancillary run' }).click();
  await expect(fin.getByText('Ancillary run created.')).toBeVisible();
  await fin
    .getByRole('row')
    .filter({ hasText: 'Ancillary (provider expenses)' })
    .filter({ hasText: 'Draft' })
    .getByRole('link')
    .first()
    .click();
  await expect(fin.getByRole('cell', { name: 'Recovery $20.00' }).first()).toBeVisible();
  await fin.getByRole('button', { name: 'Send to the fiscal supervisor' }).click();
  await expect(fin.getByText('Run sent to the fiscal supervisor.')).toBeVisible();
  await approveOne(sup, 'Ancillary run', current);
  await fin.goto('/app/finance/ancillary');
  await expect(
    fin
      .locator('section')
      .filter({ hasText: caseNumber })
      .first()
      // Increment 186: an approved adjustment is a payment of its own; its row reads Paid once the run is approved.
      .getByRole('cell', { name: 'Paid', exact: true })
      .first(),
  ).toBeVisible();
  await shot(fin, 'payments-05-ancillary-recovery');
}
