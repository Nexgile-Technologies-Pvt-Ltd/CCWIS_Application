import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { CASE } from './fixtures-cps-ir';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import {
  SCREENING_CODES,
  SCREENING_CPS_CASE,
  SCREENING_FORMS,
  SCREENING_SERVICE_CASE,
  screeningContext,
} from './fixtures-screening';
import { mockApi } from './mock-api';
import { showRail } from './rail';

/**
 * Increment 206: the screening instruments opened from the case page — the Caregiver Substance Use
 * Screening and the Youth Trafficking Indicators Screen on the service case, the Transition to
 * Adulthood Exit Survey on the CPS case — with the host wiring every instrument batch uses: the
 * stepper's draft save kept as a draft, the per-client pre-fill (DOB, address, phone), the form rail
 * in the page's rail, checklist uploads through the documents module, and zero WCAG 2.2 AA
 * violations. Desktop and the tablet projects. Synthetic data only.
 */
test.skip(({ viewport }) => (viewport?.width ?? 1280) < 768, 'desktop and tablet only');

type Post = { path: string; body: Record<string, unknown> };

async function mockScreening(page: Page, posts: Post[]): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (method === 'POST' && path.endsWith('/assessments')) {
      posts.push({ path, body: route.request().postDataJSON() });
      return route.fulfill({ status: 201, json: { id: 'syn-new-draft', result: null, status: 'draft' } });
    }
    const form = /^\/work\/forms\/(.+)$/.exec(path)?.[1];
    if (form && SCREENING_FORMS[form]) return route.fulfill({ json: SCREENING_FORMS[form] });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}/assessment-context`)
      return route.fulfill({ json: screeningContext(SERVICE_CASE_OPEN.id, 'casework.service-case') });
    if (path === `/investigation/cases/${CASE.id}/assessment-context`)
      return route.fulfill({ json: screeningContext(CASE.id, 'investigation.case') });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}`)
      return route.fulfill({ json: SCREENING_SERVICE_CASE });
    if (path === `/investigation/cases/${CASE.id}`) return route.fulfill({ json: SCREENING_CPS_CASE });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && SCREENING_CODES[code]) return route.fulfill({ json: SCREENING_CODES[code] });
    return route.fallback();
  });
}

const steps = (page: Page) => page.getByRole('navigation', { name: 'Form steps' });
const bar = (page: Page) => page.getByRole('region', { name: 'Form actions' });
const next = (page: Page) => bar(page).getByRole('button', { name: 'Next' }).click();

async function openServiceCase(page: Page, template: string): Promise<void> {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption(template);
}

test('caregiver screening: identifying information and clients pre-filled, referral hint, draft per step, rail', async ({
  page,
}) => {
  const posts: Post[] = [];
  await mockScreening(page, posts);
  await openServiceCase(page, 'pads');
  await expect(steps(page).getByRole('button')).toHaveCount(6);
  await expect(steps(page).getByRole('button').last()).toContainText('Authorization');
  await expect(page.getByLabel('Case Worker', { exact: true })).toHaveValue('SYN Case Worker');
  await expect(page.getByLabel('Worker Telephone Number')).toHaveValue('555-0100');
  await expect(page.getByLabel('Supervisor Telephone')).toHaveValue('555-0101');

  await next(page);
  await page.getByRole('button', { name: 'Add client' }).click();
  const client = page.getByRole('group', { name: /^Client 1/ });
  await client.getByLabel('Client').selectOption({ label: 'Jordan Testcase' });
  await expect(client.getByLabel('D.O.B')).toHaveValue('1994-07-21');
  await expect(client.getByLabel('Address')).toHaveValue(/1 Example Street/);
  await expect(client.getByLabel('Contact')).toHaveValue('555-0142');

  await next(page);
  const referral = page.getByRole('group', { name: 'Referral' });
  await expect(referral.getByRole('radio', { name: /not required/ })).toBeChecked();
  await page
    .getByRole('group', { name: /^3\. Drug paraphernalia/ })
    .getByLabel('Yes')
    .check();
  await expect(
    page.getByRole('group', { name: /^3\. Drug paraphernalia/ }).getByLabel('No'),
  ).not.toBeChecked();
  await expect(page.getByLabel('Comments', { exact: true })).toBeVisible();
  await expect(referral.getByRole('radio', { name: /Referral recommended/ })).toBeChecked();

  // The step's draft save keeps the instance as a draft; the form stays open.
  await bar(page).getByRole('button', { name: 'Save as draft' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]!.body).toMatchObject({
    template: 'pads',
    draft: true,
    answers: { q3: 'yes', clients: [expect.objectContaining({ contact: '555-0142' })] },
  });
  await expect(page.getByText('Assessment saved as a draft.')).toBeVisible();
  await expect(steps(page)).toBeVisible();

  await showRail(page, 'Case at a glance');
  await expect(page.getByRole('heading', { name: 'Assessment at a glance' })).toBeVisible();
  await expectAccessible(page);
});

test('trafficking screen: youth with age and Person ID, any Yes makes the referral Yes, upload from the form', async ({
  page,
}) => {
  await mockScreening(page, []);
  await openServiceCase(page, 'qyit');
  await page.getByRole('button', { name: 'Add the youth' }).click();
  const youth = page.getByRole('group', { name: /^Child Name 1/ });
  await youth.getByLabel('Child Name').selectOption({ label: 'Avery Testcase' });
  await expect(youth.getByLabel('Person ID')).toHaveValue('P-26-00001');
  await expect(youth.getByLabel('Age')).not.toHaveValue('');

  await next(page);
  await expect(page.getByRole('group', { name: /^1\. It is not uncommon/ })).toContainText('(required)');
  await page.getByLabel('Youth refused to participate in the assessment').check();
  await expect(page.getByRole('group', { name: /^1\. It is not uncommon/ })).not.toContainText('(required)');
  await page.getByLabel('Youth refused to participate in the assessment').uncheck();
  await page
    .getByRole('group', { name: /^2\. Sometimes people are prevented/ })
    .getByLabel('Yes')
    .check();

  await next(page);
  const referral = page.getByRole('group', { name: /is a referral for additional services required/ });
  await expect(referral.getByRole('radio', { name: 'Yes' })).toBeChecked();
  await expect(page.getByLabel('Referral', { exact: true })).toContainText(
    'The individual was referred to the regional navigator',
  );
  await page.getByRole('button', { name: 'Upload Supporting document' }).click();
  await expect(page.getByRole('dialog', { name: 'Upload a document' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Upload a document' })).toBeHidden();
  await expectAccessible(page);
});

test('exit survey on the CPS case: jurisdictions, the eligibility gate, save and complete', async ({
  page,
}) => {
  await mockScreening(page, []);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption('ready-by-21-exit-survey');
  await expect(page.getByText('Exit survey data is a secure, on-line database')).toBeVisible();
  await expect(page.getByLabel('Select your Jurisdiction')).toContainText('Demo County 2');
  await expect(page.getByLabel('Route to supervisor')).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: 'Save and complete' })).toBeVisible();

  await next(page);
  await page.getByRole('button', { name: 'Add the youth' }).click();
  const youth = page.getByRole('group', { name: /^Youth 1/ });
  await youth.getByRole('combobox').first().selectOption({ label: 'Avery Testcase' });
  await expect(youth.getByLabel("Enter Youth's Person ID")).toHaveValue('P-26-00001');

  await next(page);
  const eligible = page.getByRole('group', { name: /Is the Youth eligible to participate/ });
  await eligible.getByLabel('No: On Runaway').check();
  await expect(page.getByRole('group', { name: /^1\. I have a place to live/ })).toHaveCount(0);
  await eligible.getByLabel('Yes', { exact: true }).check();
  const housing = page.getByRole('group', { name: /^1\. I have a place to live/ });
  await housing.getByLabel('Yes').check();
  await expect(page.getByRole('group', { name: 'If so, I can live there for' })).toBeVisible();
  await expectAccessible(page);
});
