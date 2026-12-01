import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';

/**
 * Increment 255 (look kit rollout, People): the person profile on the kit. The breadcrumb, the
 * record header card with the orange accent (photo slot, fact strip with date of birth and age,
 * gender, Person ID, county and the alert count, Print and Edit profile), banded section cards
 * including Health › Hospitalization and Education, and the rail: summary, status tiles that open
 * their section, the pink priority alerts (a button that opens the section to act in), flags,
 * relationships and the timeline. My profile gets the header drawing and banded cards. Zero WCAG
 * 2.2 AA violations at 1440, 1024, 768 and 390. Synthetic data only.
 */
const PROFILE = { ...PERSON_PROFILE, ethnicity: null };

async function open(page: Page) {
  await mockApi(page);
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/profile`, (route) =>
    route.fulfill({ json: PROFILE }),
  );
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Avery SYN Middle Testcase');
}

/** The rail is collapsed by default below 80rem (increment 199); open it where it is. */
async function rail(page: Page) {
  const show = page.getByRole('button', { name: 'Show person at a glance' });
  if (await show.isVisible()) await show.click();
  return page.getByRole('complementary', { name: 'Person at a glance' });
}

test('the header card: breadcrumb, fact strip, Print and Edit profile', async ({ page }) => {
  await open(page);
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Workspace' }),
  ).toBeVisible();
  const header = page.getByRole('region', { name: 'Avery SYN Middle Testcase' });
  for (const label of ['Born', 'Gender', 'Person ID', 'County', 'Alerts'])
    await expect(header.getByText(label, { exact: true })).toBeVisible();
  await expect(header.getByText('Ramsey', { exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Print' })).toBeVisible();
  await expectAccessible(page);
  await header.getByRole('button', { name: 'Edit profile' }).click();
  await expect(page.getByRole('button', { name: 'Save the profile' })).toBeVisible();
});

test('banded section cards: Profile, Hospitalization and Education', async ({ page }) => {
  await open(page);
  await expect(page.locator('section.ds-banded[aria-labelledby="demo-h"]')).toBeVisible();
  await page.getByRole('tab', { name: 'Hospitalization', exact: true }).click();
  await expect(page.locator('section.ds-banded[aria-labelledby="hosp-h"]')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Education', exact: true }).click();
  await expect(page.locator('section.ds-banded[aria-labelledby="edu-h"]')).toBeVisible();
  await expectAccessible(page);
});

test('the rail: status tiles and the priority alert open their section', async ({ page }) => {
  await open(page);
  const r = await rail(page);
  const menu = page.getByRole('tablist', { name: 'Person profile' });
  await expect(r.getByRole('group', { name: 'Person at a glance figures' })).toBeVisible();
  await expect(r.getByText('Alerts and flags')).toBeVisible();
  await expect(r.getByRole('heading', { name: /Priority alerts/ })).toBeVisible();
  await expectAccessible(page);
  await r
    .getByRole('group', { name: 'Person at a glance figures' })
    .getByRole('button', { name: /Addresses/ })
    .click();
  await expect(menu.getByRole('tab', { name: 'Address', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await r.getByRole('button', { name: /Required profile answers missing/ }).click();
  await expect(menu.getByRole('tab', { name: 'Profile', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('My profile: the header drawing and banded cards', async ({ page }) => {
  await mockApi(page);
  await page.goto('/app/profile');
  await expect(page.getByRole('heading', { level: 1, name: 'My profile' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'About you' })).toBeVisible();
  await expectAccessible(page);
});
