import { expect, test } from '@playwright/test';
import { PERSONS } from './fixtures-cps-ir';
import { courtView } from './fixtures-court';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/**
 * Increment 267 (ADP1-24, ADP1-27, ADP4-7, GAP2-32, GAP2-33; defect D12): saving a court order with
 * TPR Granted opens the TPR detail for the parent, pre-filled; legal custody names the person who
 * holds a person custody, disables the person for an agency custody and warns of overlaps. Zero
 * WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

const openCourt = async (page: import('@playwright/test').Page) => {
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  await courtTab(page, 'Legal Custody');
  await expect(page.getByRole('heading', { name: 'Legal Custody', exact: true })).toBeVisible();
};

test('a TPR Granted order opens the pre-filled TPR detail; Save records the parent', async ({ page }) => {
  const rights: unknown[] = [];
  await page.route('**/api/v1/court/hearings/h3/order', (route) =>
    route.fulfill({ status: 201, json: { id: 'o3' } }),
  );
  await page.route('**/api/v1/court/orders/o3/tpr-prefill', (route) =>
    route.fulfill({
      json: {
        orderId: 'o3',
        childPersonId: PERSONS.child.id,
        decision: 'granted',
        contested: 'no',
        petitionOn: day(-20),
        decisionOn: day(-2),
        parents: [{ parentPersonId: PERSONS.parent.id, recorded: false }],
      },
    }),
  );
  await page.route(`**/api/v1/court/cases/${CASE_ID}/parental-rights`, async (route) => {
    rights.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { id: 'r2' } });
  });
  await openCourt(page);
  await courtTab(page, 'Court Order');
  await page.getByRole('button', { name: /^Record the order of the review hearing/ }).click();
  const order = page.getByRole('group', { name: /Order of the review hearing/ });
  await order.getByLabel('TPR Granted').check();
  await order.getByLabel(/^Court order details/).fill('SYN: parental rights terminated.');
  await order.getByRole('button', { name: 'Save the order' }).click();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Termination of Parental Rights (TPR) detail' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Parent name')).toBeDisabled();
  await expect(dialog.getByLabel('Parent name')).toHaveValue(PERSONS.parent.id);
  await expect(dialog.getByLabel('TPR granted')).toBeChecked();
  await expect(dialog.getByLabel('Uncontested')).toBeChecked();
  await expect(dialog.getByLabel(/^TPR petition date/)).toHaveValue(day(-20));
  await expect(dialog.getByLabel(/^TPR decision date/)).toHaveValue(day(-2));
  await expect(dialog.getByLabel('Relationship')).toHaveValue('biological-mother');
  await expectAccessible(page);
  await dialog.getByLabel('Method of service').selectOption('personal');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => rights.length).toBe(1);
  expect(rights[0]).toMatchObject({
    childPersonId: PERSONS.child.id,
    parentPersonId: PERSONS.parent.id,
    decision: 'granted',
    status: 'terminated',
    effectiveOn: day(-2),
    details: {
      contested: 'no',
      petitionOn: day(-20),
      decisionOn: day(-2),
      relationship: 'biological-mother',
      methodOfService: 'personal',
    },
  });
  await expect(dialog).toBeHidden();
  await expect(page.getByText('TPR details saved successfully')).toBeVisible();
});

test('custody a person holds names them; an agency custody takes no person (D12)', async ({ page }) => {
  await openCourt(page);
  await page.getByLabel('Child', { exact: true }).selectOption({ label: 'Avery Testcase' });
  const grid = page.getByRole('table', { name: 'Legal custody' });
  await expect(grid.getByRole('cell', { name: 'The agency' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add legal custody' }).click();
  const form = page.getByRole('group', { name: /^Add legal custody/ });
  await form.getByLabel(/^Legal custody/).selectOption({ label: 'Committed to the agency' });
  await expect(form.getByLabel(/^Name\/Relationship/)).toBeDisabled();
  await expect(form.getByLabel('Custodian name')).toBeDisabled();
  await expect(form.getByText('An agency holds this custody; no person is named.')).toBeVisible();

  await form.getByLabel(/^Legal custody/).selectOption({ label: 'Custody and Guardianship to Relative' });
  await form.getByLabel(/^Begin date/).fill(day(-1));
  await expect(form.getByText(/^Saving ends “The agency” from/)).toBeVisible();
  await expect(form.getByRole('button', { name: 'Add information' })).toBeDisabled();
  await form.getByLabel('Custodian name').fill('SYN Relative Guardian');
  await expect(form.getByRole('button', { name: 'Add information' })).toBeEnabled();
  await expectAccessible(page);
});

test('warns of custody of the child on another case of the agency (D12)', async ({ page }) => {
  await page.route(`**/api/v1/court/cases/${CASE_ID}`, (route) =>
    route.fulfill({
      json: {
        ...courtView(CASE_ID, true),
        custodyElsewhere: [
          {
            childPersonId: PERSONS.child.id,
            childName: 'Avery Testcase',
            custodian: 'committed-agency',
            fromOn: day(-40),
            toOn: null,
          },
        ],
      },
    }),
  );
  await openCourt(page);
  await page.getByLabel('Child', { exact: true }).selectOption({ label: 'Avery Testcase' });
  await expect(page.getByText(/^Another case of the agency records custody of Avery Testcase/)).toBeVisible();
  await expectAccessible(page);
});
