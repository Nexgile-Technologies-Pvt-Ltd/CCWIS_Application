import { expect, type Page, test } from '@playwright/test';
import type { FormDefinition } from '@ccwis/engine-forms';
import {
  CANS_F,
  CANS_OHP,
  CANS_QI_RULE,
  DV_LETHALITY,
  DV_LETHALITY_LEVEL,
  DV_LETHALITY_POINTS,
  DV_LETHALITY_RESULT,
  PRODUCT_DEFAULTS,
} from '../../../packages/model/dist/index.js';
import { expectAccessible } from './axe';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { mockApi } from './mock-api';

/**
 * Increment 212: the CANS out-of-home, CANS-F and domestic violence lethality forms opened on the
 * service case (the product definitions, served as the API serves them, rule tables attached), and
 * the CANS Summary Sheet on the design-system page. Desktop and tablet; zero WCAG violations.
 * Synthetic data only.
 */
const LETHALITY: FormDefinition = {
  ...DV_LETHALITY,
  scoring: { ...DV_LETHALITY.scoring!, resolved: { points: DV_LETHALITY_POINTS, level: DV_LETHALITY_LEVEL } },
  sections: DV_LETHALITY.sections.map((s) => ({
    ...s,
    fields: s.fields.map((f) =>
      f.decision ? { ...f, decision: { ...f.decision, resolved: DV_LETHALITY_RESULT } } : f,
    ),
  })),
};
const CANS: FormDefinition = {
  ...CANS_OHP,
  ratingSummary: {
    ...CANS_OHP.ratingSummary!,
    rule: { ...CANS_OHP.ratingSummary!.rule!, resolved: CANS_QI_RULE },
  },
};
const FORMS: Record<string, FormDefinition> = {
  [LETHALITY.key]: LETHALITY,
  [CANS.key]: CANS,
  [CANS_F.key]: CANS_F,
};
const template = (key: string, form: string) => ({
  template: key,
  form,
  perChild: false,
  dueDays: 0,
  legacy: false,
  offered: true,
  count: 0,
  lastStatus: null,
  documents: [],
});
const CASE = {
  ...SERVICE_CASE_OPEN,
  assessments: {
    templates: [
      template('lap', LETHALITY.key),
      template('cans-ohp', CANS.key),
      template('cans-f', CANS_F.key),
    ],
    items: [],
    due: [],
  },
};
const LABELS = [
  { key: 'lap', label: 'LAP (Lethality Assessment Program)' },
  { key: 'cans-ohp', label: 'CANS-Out of Home Placement Service' },
  { key: 'cans-f', label: 'CANS-F' },
];
const CODES = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values]));

async function mockInstruments(page: Page): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const form = /^\/work\/forms\/(.+)$/.exec(path)?.[1];
    if (form && FORMS[form])
      return route.fulfill({ json: { key: form, version: 1, definition: FORMS[form] } });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}`) return route.fulfill({ json: CASE });
    if (path === '/config/code-tables/inhome-assessment-type/values') return route.fulfill({ json: LABELS });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && CODES.has(code)) return route.fulfill({ json: CODES.get(code) });
    if (path === '/documents') return route.fulfill({ json: [] });
    return route.fallback();
  });
}

async function open(page: Page, template: string): Promise<void> {
  await mockInstruments(page);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption(template);
}

const steps = (page: Page) => page.getByRole('navigation', { name: 'Form steps' });

test('lethality screen: four steps, a Yes on question 1 pre-selects High-Danger based on score', async ({
  page,
}) => {
  await open(page, 'lap');
  await expect(steps(page).getByRole('button')).toHaveCount(4);
  await steps(page)
    .getByRole('button', { name: /Screen/ })
    .click();
  await expect(page.getByText('A "Yes" response to any of Questions #1-3')).toBeVisible();
  await page
    .getByRole('group', { name: /1\. Have they ever used a weapon/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await steps(page)
    .getByRole('button', { name: /Assessment/ })
    .click();
  await expect(page.getByLabel('Victim is High-Danger based on score')).toBeChecked();
  await expect(page.getByLabel('Victim is High-Danger based on first responder belief')).toBeEnabled();
  await steps(page)
    .getByRole('button', { name: /Sign-off/ })
    .click();
  await expect(page.getByText('1-800-799-SAFE (7233)')).toBeVisible();
  await expectAccessible(page);
});

test('CANS out-of-home: steps with icons, strengths start at 3 with the comment required, sub-items indented', async ({
  page,
}) => {
  await open(page, 'cans-ohp');
  await expect(steps(page).getByRole('button')).toHaveCount(8);
  await expect(steps(page).getByRole('button').last()).toContainText('Approval');
  await expect(page.getByText('Life Threat').first()).toBeVisible();
  await steps(page)
    .getByRole('button', { name: /Child Needs and Behavior/ })
    .click();
  const optimism = page.getByRole('group', { name: /^Optimism/ });
  await expect(optimism.getByRole('radio', { name: /^3 No strength/ })).toBeChecked();
  await expect(page.getByLabel(/Comments: Optimism/)).toBeVisible();
  await expectAccessible(page);
  await steps(page)
    .getByRole('button', { name: /Current Caregiver Needs/ })
    .click();
  await expect(page.getByRole('button', { name: 'ADD caregiver' })).toBeVisible();
  await expectAccessible(page);
});

test('CANS-F: per-child entries show the child risk behaviours when Risk Behaviors is 2 or more', async ({
  page,
}) => {
  await open(page, 'cans-f');
  await expect(steps(page).getByRole('button')).toHaveCount(7);
  await expectAccessible(page);
  await steps(page)
    .getByRole('button', { name: /Comprehensive Child Assessment/ })
    .click();
  await page.getByRole('button', { name: 'ADD child' }).click();
  await expect(page.getByText('Suicide Risk')).toHaveCount(0);
  await page
    .getByRole('group', { name: /^Risk Behaviors/ })
    .getByRole('radio', { name: /^2/ })
    .check();
  await expect(page.getByText('Suicide Risk').first()).toBeVisible();
  await expectAccessible(page);
});

test('CANS Summary Sheet: QI box, strengths, trauma and actionable needs with PP1 and CCG rows', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/app/design-system');
  const sheet = page.locator('#ds-cans-summary');
  await expect(sheet.getByRole('heading', { name: 'CANS Summary Sheet', level: 3 })).toBeVisible();
  await expect(sheet.getByRole('group', { name: 'For Use By Qualified Individual (QI) Only' })).toContainText(
    'High',
  );
  await expect(sheet).toContainText('Example caregiver need - PP1');
  await expect(sheet).toContainText('Example caregiver need - CCG');
  await expect(sheet.getByRole('button', { name: 'Print CANS summary sheet' })).toBeVisible();
  await expectAccessible(page);
});
