import { expect, test } from '@playwright/test';
import { IVE_FC_183_CODES, IVE_FC_183_VIEW, IVE_WORKSHEET_FORM_V4 } from './fixtures-ive-fc-183';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 183 (IVE-FC-46, FC-47, FC-52, FC-42/43, FC-50): the placement step lists placements and
 * living arrangements with the provider id and address; the income and asset rows show the entry
 * stamp, the data source and the asset's address; zero WCAG 2.1 AA violations at desktop and 390 px.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/v1/eligibility/determinations/${IVE_FC_183_VIEW.id}`, (r) =>
    r.fulfill({ json: IVE_FC_183_VIEW }),
  );
  await page.route('**/api/v1/work/forms/ive.worksheet', (r) => r.fulfill({ json: IVE_WORKSHEET_FORM_V4 }));
  for (const [table, values] of Object.entries(IVE_FC_183_CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (r) => r.fulfill({ json: values }));
});

test('placements and living arrangements, stamped income and the asset address', async ({ page }) => {
  await page.goto(`/app/eligibility/determinations/${IVE_FC_183_VIEW.id}`);
  const step = page.getByRole('table', { name: 'Placements & Living Arrangements' });
  await expect(
    step.getByRole('columnheader', { name: 'Is Living Arrangement same as Placement?' }),
  ).toBeVisible();
  await expect(step.getByRole('cell', { name: 'SYN Foster Home - SYN-PRV-002' })).toBeVisible();
  await expect(step.getByRole('cell', { name: '5 SYN Respite Lane, Synville, MN-55002' })).toBeVisible();
  await expect(step.getByRole('cell', { name: 'Living', exact: true })).toBeVisible();
  await expect(page.getByText('Data Source: Person › Finance income')).toBeVisible();
  await expect(page.getByLabel('Account Number')).toHaveValue('SYN-ACCT-1');
  await expect(page.getByLabel('Zipcode')).toHaveValue('55001');
  await expectAccessible(page);
});

test('the deprivation reason shows only for an absence; the relative address is editable', async ({
  page,
}) => {
  await page.goto(`/app/eligibility/determinations/${IVE_FC_183_VIEW.id}`);
  await expect(page.getByRole('heading', { name: 'Eligibility worksheet' })).toBeVisible();
  const deprivation = page.getByRole('table', { name: 'Deprivation' });
  await expect(deprivation.getByRole('combobox', { name: /Reason for absence/ })).toBeVisible();
  await expect(deprivation.getByText('Not applicable').first()).toBeVisible();
  await page.getByRole('button', { name: 'Add a specified relative' }).click();
  await expect(
    page
      .getByRole('table', { name: 'Specified relatives' })
      .getByRole('textbox', { name: /Physical Address/ }),
  ).toBeEditable();
  await expectAccessible(page);
});
