import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';

/**
 * Increment 230 (OOH-D-46 person side, Q-9): Person profile › Health › Hospitalization. The grid
 * (ER visit date, admission date, hospital name, type of hospitalization, overstay, discharge date)
 * with View, the view, and "+ Add hospitalization" with its error summary; a viewer without the
 * sensitive permission sees neither the stays nor Add. Zero WCAG 2.2 AA violations at desktop,
 * tablet and phone widths. Synthetic data only.
 */
const at = (id: string, fields: Record<string, unknown>) => ({
  id,
  version: 0,
  fromOn: null,
  toOn: null,
  note: null,
  updatedAt: '2026-10-01T00:00:00.000Z',
  psychotropic: false,
  provider: null,
  afcarsCondition: null,
  medicalCondition: null,
  details: {},
  ...fields,
});
const HEALTH = {
  restricted: false,
  items: [
    ...PERSON_PROFILE.sections.health.items,
    at('SYN-hosp-1', {
      type: 'hospitalization',
      description: 'Hospitalization at SYN General Hospital · overstay yes',
      fromOn: '2026-09-02',
      toOn: '2026-09-20',
      provider: 'SYN General Hospital',
      details: {
        hospitalization: {
          erVisitOn: '2026-09-02',
          admittedOn: '2026-09-03',
          hospitalName: 'SYN General Hospital',
          hospitalizationType: 'psychiatric',
          reason: 'illness',
          overstay: 'yes',
          overstayStartOn: '2026-09-10',
          overstayReason: 'no-placement',
          dischargedOn: '2026-09-20',
          livingArrangementId: '01900000-0000-7000-8000-000000000230',
        },
      },
    }),
    // Recorded before increment 230: free text only.
    at('SYN-hosp-2', {
      type: 'hospitalization',
      description: 'Hospital stay while in care',
      fromOn: '2026-06-01',
    }),
  ],
};
const CODES: Record<string, { key: string; label: string }[]> = {
  'hospitalization-type': [
    { key: 'medical', label: 'Medical' },
    { key: 'psychiatric', label: 'Psychiatric' },
    { key: 'other', label: 'Other' },
  ],
  'hospitalization-reason': [
    { key: 'illness', label: 'Illness' },
    { key: 'injury', label: 'Injury' },
  ],
  'overstay-reason': [{ key: 'no-placement', label: 'No placement available' }],
};

async function hospitalApi(page: Page, opts: { sensitive: boolean } = { sensitive: true }) {
  const posts: unknown[] = [];
  await mockApi(page);
  // Registered after mockApi, so these win for their paths.
  for (const [table, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/profile`, (route) =>
    route.fulfill({
      json: {
        ...PERSON_PROFILE,
        canSeeSensitive: opts.sensitive,
        sections: {
          ...PERSON_PROFILE.sections,
          health: opts.sensitive ? HEALTH : { restricted: true, items: [] },
        },
      },
    }),
  );
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/sections/health`, (route) => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id: 'SYN-hosp-new' } });
  });
  return posts;
}

async function openHospitalization(page: Page) {
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const tab = page.getByRole('tablist', { name: 'Person profile' }).getByRole('tab', {
    name: 'Hospitalization',
  });
  await tab.click();
  await expect(page.getByRole('heading', { level: 2, name: 'Hospitalization' })).toBeVisible();
}

test('the grid lists the stays with the six columns and View; the view shows every field', async ({
  page,
}) => {
  await hospitalApi(page);
  await openHospitalization(page);
  const grid = page.getByRole('table', { name: /Hospitalizations/ });
  for (const name of [
    'ER visit date',
    'Admission date',
    'Hospital name',
    'Type of hospitalization',
    'Overstay',
    'Discharge date',
  ])
    await expect(grid.getByRole('columnheader', { name: new RegExp(name) }).first()).toBeVisible();
  await expect(grid.getByRole('row')).toHaveCount(3);
  await expect(grid.getByText('Psychiatric')).toBeVisible();
  await expect(grid.getByText('Not discharged')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: /^View the hospitalization at SYN General Hospital/ }).click();
  const heading = page.getByRole('heading', { level: 3, name: 'Hospitalization at SYN General Hospital' });
  await expect(heading).toBeFocused();
  const view = page.getByRole('region', { name: 'Hospitalization at SYN General Hospital' });
  await expect(view.getByText('No placement available')).toBeVisible();
  await expect(view.getByText('An approved living arrangement')).toBeVisible();
  await expectAccessible(page);
  await view.getByRole('button', { name: 'Close the hospitalization' }).click();
  await expect(view).toHaveCount(0);
});

test('+ Add hospitalization: the error summary takes focus, then the stay is sent with its details', async ({
  page,
}) => {
  const posts = await hospitalApi(page);
  await openHospitalization(page);
  await page.getByRole('button', { name: 'Add hospitalization' }).click();
  await page.getByRole('button', { name: 'Save hospitalization' }).click();
  await expect(page.getByText('The hospitalization was not saved')).toBeVisible();
  await expect(
    page.locator('div[tabindex="-1"]').filter({ hasText: 'The hospitalization was not saved' }),
  ).toBeFocused();
  await expect(page.getByLabel('Hospital name')).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page);
  expect(posts).toHaveLength(0);
  await page.getByLabel('ER visit date').fill('2026-10-02');
  await page.getByLabel('Admission date').fill('2026-10-02');
  await page.getByLabel('Hospital name').fill('SYN Valley Hospital');
  await page.getByLabel('Type of hospitalization').selectOption('medical');
  await page.getByLabel('Reason for hospitalization').selectOption('injury');
  await page.getByRole('radio', { name: 'Yes' }).check();
  await page.getByLabel('Overstay start date').fill('2026-10-05');
  await page.getByLabel('Reason for overstay').selectOption('no-placement');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save hospitalization' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toEqual({
    type: 'hospitalization',
    details: {
      hospitalization: {
        erVisitOn: '2026-10-02',
        admittedOn: '2026-10-02',
        hospitalName: 'SYN Valley Hospital',
        hospitalizationType: 'medical',
        reason: 'injury',
        overstay: 'yes',
        overstayStartOn: '2026-10-05',
        overstayReason: 'no-placement',
      },
    },
  });
  await expect(page.getByText('Hospitalization saved.')).toBeVisible();
});

test('without the sensitive permission: no stays and no Add', async ({ page }) => {
  await hospitalApi(page, { sensitive: false });
  await openHospitalization(page);
  await expect(page.getByText('You do not have access to hospitalizations.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add hospitalization' })).toHaveCount(0);
  await expectAccessible(page);
});
