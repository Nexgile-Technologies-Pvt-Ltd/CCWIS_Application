import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';

/**
 * Video 10 validation (spec C-2.3, C-2.4, C-2.9, C-2.12): the person profile's other gaps, mocked.
 * A second primary phone asks "Replace the primary?" and resends with the confirmation; Military
 * says it is for adults and offers no Add for a child; NYTD surveys sit under their wave; a living
 * arrangement is edited (If-Match) and entered in error with a reason. Zero WCAG 2.2 AA violations.
 * Synthetic data only.
 */
const ID = PERSON_PROFILE.id;
const LA = '01900000-0000-7000-8000-0000000000a1';

const RECORDS = {
  kinds: [
    {
      kind: 'living-arrangement',
      form: 'person.living-arrangement',
      label: 'Living arrangement',
      minAge: 0,
      allowed: true,
    },
    { kind: 'military', form: 'person.military', label: 'Military service', minAge: 18, allowed: false },
    { kind: 'nytd', form: 'person.nytd', label: 'NYTD survey', minAge: 0, allowed: true },
  ],
  relatedPersons: [],
  livingArrangementCase: null,
  items: [
    {
      id: LA,
      kind: 'living-arrangement',
      answers: { type: 'mothers-home', startOn: '2026-09-01' },
      completedAt: '2026-09-01T15:00:00Z',
      version: 3,
    },
    ...[
      ['syn-nytd-17', '2022-03-01', 'age-17', 'Age 17 (baseline)'],
      ['syn-nytd-19', '2024-03-01', 'age-19', 'Age 19 (follow-up)'],
    ].map(([id, surveyedOn, key, label]) => ({
      id,
      kind: 'nytd',
      answers: { surveyedOn, reportingStatus: 'participated' },
      completedAt: `${surveyedOn}T15:00:00Z`,
      version: 0,
      wave: { key, label },
    })),
  ],
};
const NYTD_FORM = {
  version: 2,
  definition: {
    key: 'person.nytd',
    version: 2,
    sections: [
      {
        key: 'survey',
        label: 'NYTD survey',
        fields: [
          { key: 'surveyedOn', label: 'Survey date', type: 'date', required: true },
          { key: 'reportingStatus', label: 'Outcomes reporting status', type: 'text', required: true },
        ],
      },
    ],
  },
};

async function profileApi(page: Page) {
  const sent: { method: string; url: string; body: unknown; ifMatch?: string | undefined }[] = [];
  await mockApi(page);
  await page.route(`**/api/v1/persons/${ID}/records`, (route) => route.fulfill({ json: RECORDS }));
  await page.route('**/api/v1/work/forms/person.nytd', (route) => route.fulfill({ json: NYTD_FORM }));
  await page.route(`**/api/v1/persons/${ID}/records/living-arrangement/**`, (route) => {
    const r = route.request();
    sent.push({ method: r.method(), url: r.url(), body: r.postDataJSON(), ifMatch: r.headers()['if-match'] });
    return route.fulfill({ status: r.method() === 'PUT' ? 200 : 201, json: { id: 'SYN-new' } });
  });
  await page.route(`**/api/v1/persons/${ID}/sections/contacts`, (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sent.push({ method: 'POST', url: route.request().url(), body });
    if (body['preferred'] === true && body['replacePrimary'] !== true)
      return route.fulfill({
        status: 422,
        json: {
          code: 'VALIDATION_FAILED',
          message: '555-0100 is the primary phone number. Replace it?',
          details: [
            {
              field: 'preferred',
              code: 'REPLACE_PRIMARY',
              message: '555-0100 stops being the primary phone number and is end-dated.',
            },
          ],
          correlationId: 'SYN-corr',
        },
      });
    return route.fulfill({ status: 201, json: { id: 'SYN-phone' } });
  });
  return sent;
}

async function open(page: Page, tab: string) {
  await page.goto(`/app/persons/${ID}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page
    .getByRole('tablist', { name: 'Person profile' })
    .getByRole('tab', { name: tab, exact: true })
    .click();
}

test('C-2.4: a second primary phone asks to replace the current one, then resends confirmed', async ({
  page,
}) => {
  const sent = await profileApi(page);
  await open(page, 'Contact info');
  await page.getByRole('button', { name: 'Add phone number' }).click();
  const form = page.getByRole('group', { name: 'Add phone number' });
  await form.getByLabel('Phone number (required)').fill('555-0199');
  await form.getByLabel('Type (required)').selectOption({ index: 1 });
  await form.getByLabel('Primary phone number').check();
  await form.getByRole('button', { name: 'Save' }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask.getByText('555-0100 is the primary phone number. Replace it?')).toBeVisible();
  await expect(ask.getByText(/is end-dated/)).toBeVisible();
  await expectAccessible(page);
  await ask.getByRole('button', { name: 'Yes, replace the primary' }).click();
  await expect.poll(() => sent.filter((s) => s.url.endsWith('/sections/contacts')).length).toBe(2);
  expect(sent.at(-1)!.body).toMatchObject({ value: '555-0199', preferred: true, replacePrimary: true });
  await expect(page.getByText('Phone number saved.').first()).toBeVisible();
});

test('C-2.4: "No, keep the current primary" closes the question and unticks primary', async ({ page }) => {
  await profileApi(page);
  await open(page, 'Contact info');
  await page.getByRole('button', { name: 'Add phone number' }).click();
  const form = page.getByRole('group', { name: 'Add phone number' });
  await form.getByLabel('Phone number (required)').fill('555-0199');
  await form.getByLabel('Type (required)').selectOption({ index: 1 });
  await form.getByLabel('Primary phone number').check();
  await form.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'No, keep the current primary' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(form.getByLabel('Primary phone number')).not.toBeChecked();
});

test('C-2.9: Military is for adults: a note and no Add for this child', async ({ page }) => {
  await profileApi(page);
  await open(page, 'Military');
  await expect(page.getByText('Military service is recorded for people aged 18 and over.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add military service' })).toHaveCount(0);
  await expectAccessible(page);
});

test('C-2.12: NYTD surveys grouped by wave', async ({ page }) => {
  await profileApi(page);
  await open(page, 'NYTD');
  await expect(
    page.getByRole('heading', { level: 3, name: /^Age 17 \(baseline\) · 1 survey$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 3, name: /^Age 19 \(follow-up\) · 1 survey$/ }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('C-2.3: a living arrangement is edited with its version and entered in error with a reason', async ({
  page,
}) => {
  const sent = await profileApi(page);
  await open(page, 'Living arrangement');
  await page.getByRole('button', { name: 'Edit this living arrangement' }).click();
  await page.getByRole('textbox', { name: /^Start date/ }).fill('2026-09-02');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save the changed living arrangement' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ method: 'PUT', ifMatch: '3' });
  expect((sent[0]!.body as { answers: Record<string, unknown> }).answers).toMatchObject({
    startOn: '2026-09-02',
  });
  expect(sent[0]!.url).toContain(`/records/living-arrangement/${LA}`);
  await page.getByRole('button', { name: 'Entered in error' }).click();
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
  await page.getByLabel(/^Why remove it/).fill('SYN: entered on the wrong person');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ method: 'POST', body: { reason: 'SYN: entered on the wrong person' } });
  expect(sent[1]!.url).toContain(`/records/living-arrangement/${LA}/remove`);
});
