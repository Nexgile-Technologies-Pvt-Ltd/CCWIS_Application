import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSON_PROFILE } from './fixtures-person';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';

/**
 * Increment 214 (C-2.1, D person profile, Q8, Q10): the person profile shell. The header carries the
 * name, the Person ID and the photo; the left menu is grouped; the right rail has the card summary,
 * alerts, quick actions and the timeline; `?edit=person` opens the profile form; the photo can be
 * replaced and removed by a viewer with the person-photo category. Zero WCAG 2.2 AA violations at
 * desktop and tablet widths. Synthetic data only.
 */
const PHOTO_ID = '01900000-0000-7000-8000-00000000a214';
// The smallest valid PNG (1x1, synthetic).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const PROFILE = {
  ...PERSON_PROFILE,
  personNumberSeq: 21401,
  photoDocumentId: PHOTO_ID,
  livingArrangement: 'college',
  livingArrangementDescription: 'SYN dormitory',
  // A child without ethnicity: the rail warns that a required profile answer is missing.
  ethnicity: null,
};

async function photoApi(page: Page, opts: { photoAccess: boolean; photo: boolean }): Promise<string[]> {
  const calls: string[] = [];
  await mockApi(page);
  // Registered after mockApi, so these win for their paths.
  await page.route('**/api/v1/platform/session', (route) =>
    route.fulfill({
      json: {
        ...SESSION,
        permissions: {
          ...SESSION.permissions,
          ...(opts.photoAccess ? { 'documents.category-person-photo.access': 'use' } : {}),
        },
      },
    }),
  );
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/profile`, (route) =>
    route.fulfill({ json: opts.photo ? PROFILE : { ...PROFILE, photoDocumentId: null } }),
  );
  await page.route(`**/api/v1/documents/${PHOTO_ID}/download`, (route) =>
    route.fulfill({ json: { url: '/syn-person-photo.png', expiresInSeconds: 300 } }),
  );
  await page.route('**/syn-person-photo.png', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/photo`, (route) => {
    calls.push(`${route.request().method()} ${route.request().headers()['if-match']}`);
    return route.fulfill({ json: { id: PERSON_PROFILE.id, version: 4, photoDocumentId: null } });
  });
  return calls;
}

/** The rail is collapsed by default below 80rem (increment 199); open it where it is. */
async function openRail(page: Page) {
  const show = page.getByRole('button', { name: 'Show person at a glance' });
  if (await show.isVisible()) await show.click();
  return page.getByRole('complementary', { name: 'Person at a glance' });
}

// Desktop and tablet; the 390 px layout of the profile is covered by person-a11y.spec.ts.
test.skip(({ viewport }) => (viewport?.width ?? 0) < 700, 'desktop and tablet only');

test('header: name, Person ID and photo; grouped menu; rail summary, alerts, actions, timeline', async ({
  page,
}) => {
  await photoApi(page, { photoAccess: true, photo: true });
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Avery SYN Middle Testcase');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Person ID 21401');
  await expect(page.getByRole('img', { name: 'Photo of Avery Testcase' })).toBeVisible();
  const menu = page.getByRole('tablist', { name: 'Person profile' });
  for (const name of ['Profile', 'Address', 'Contact info', 'Health', 'Education', 'Finance', 'NYTD'])
    await expect(menu.getByRole('tab', { name, exact: true })).toBeVisible();
  const rail = await openRail(page);
  await expect(rail.getByText('Person summary')).toBeVisible();
  await expect(rail.getByText('21401', { exact: true })).toBeVisible();
  await expect(rail.getByText('Required profile answers missing')).toBeVisible();
  await expect(rail.getByText('Ethnicity', { exact: true })).toBeVisible();
  await expect(rail.getByRole('button', { name: 'Edit profile' })).toBeVisible();
  await expect(rail.getByText('Person record created')).toBeVisible();
  await expectAccessible(page);
  // A quick action opens its section.
  await rail.getByRole('button', { name: 'Phones and emails' }).first().click();
  await expect(menu.getByRole('tab', { name: 'Contact info', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expectAccessible(page);
});

test('?edit=person opens the profile form with the living arrangement (increment 213 Edit link)', async ({
  page,
}) => {
  await photoApi(page, { photoAccess: true, photo: true });
  await page.goto(`/app/persons/${PERSON_PROFILE.id}?edit=person`);
  await expect(page.getByRole('button', { name: 'Save the profile' })).toBeVisible();
  await expect(page.getByLabel('Current living arrangement')).toHaveValue('college');
  await expect(page.getByLabel('Living arrangement description')).toHaveValue('SYN dormitory');
  // CW-ASMT-001: Save (and Cancel) in the section header too, besides the form's own at its end.
  await expect(page.getByRole('button', { name: 'Save profile changes' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Change the profile' })).toBeVisible();
  // The rail's Edit profile opens it again.
  await (await openRail(page)).getByRole('button', { name: 'Edit profile' }).click();
  await expect(page.getByRole('button', { name: 'Save the profile' })).toBeVisible();
});

test('the photo: replace and remove for the photo category; removing asks the API with If-Match', async ({
  page,
}) => {
  const calls = await photoApi(page, { photoAccess: true, photo: true });
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('button', { name: 'Replace photo' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed.')).toBeVisible();
  expect(calls).toEqual([`DELETE ${PERSON_PROFILE.version}`]);
  await expectAccessible(page);
});

test('without the photo category: initials, no photo controls', async ({ page }) => {
  await photoApi(page, { photoAccess: false, photo: false });
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Person ID 21401');
  await expect(page.getByRole('button', { name: /photo/i })).toHaveCount(0);
  await expect(page.getByRole('img', { name: /^Photo of/ })).toHaveCount(0);
  await expectAccessible(page);
});
