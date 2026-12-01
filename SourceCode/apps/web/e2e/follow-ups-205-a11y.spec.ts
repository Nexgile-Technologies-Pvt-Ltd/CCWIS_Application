import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import {
  PLACEMENT_CODES,
  PLACEMENT_CONTEXT,
  PLACEMENT_FORMS,
  PLACEMENT_SERVICE_CASE,
  REFERRAL_ID,
} from './fixtures-placement';
import { mockApi } from './mock-api';
import { showRail } from './rail';

/**
 * Increment 205 (A-19): the form rail's "Linked follow-ups" on a service case — the open follow-ups
 * of the case (the Placement Request a meeting referral raised, a CANS reminder from a behavioural
 * health entry), each with "Start the assessment" when its template can be started, which opens
 * that assessment. Zero axe violations. Desktop and tablet. Synthetic data only.
 */
test.skip(({ viewport }) => (viewport?.width ?? 1280) < 768, 'desktop and tablet only');

const due = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const FOLLOW_UPS = [
  {
    key: `assessment-follow-up:placement-request:${REFERRAL_ID}`,
    followUp: 'placement-request',
    label: 'Placement request',
    template: 'placement-request-attachment-a',
    dueAt: due(5),
    status: 'open',
    raisedBy: REFERRAL_ID,
  },
  {
    key: 'assessment-follow-up:cans-ohp-reminder:syn-person-child',
    followUp: 'cans-ohp-reminder',
    label: 'CANS out-of-home (behavioural health entry)',
    template: 'cans-ohp',
    dueAt: due(30),
    status: 'open',
    raisedBy: 'syn-person-child',
  },
];
const CASE = {
  ...PLACEMENT_SERVICE_CASE,
  assessments: { ...PLACEMENT_SERVICE_CASE.assessments, followUps: FOLLOW_UPS },
};

async function open(page: Page): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const form = /^\/work\/forms\/(.+)$/.exec(path)?.[1];
    if (form && PLACEMENT_FORMS[form]) return route.fulfill({ json: PLACEMENT_FORMS[form] });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}/assessment-context`)
      return route.fulfill({ json: PLACEMENT_CONTEXT });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}`) return route.fulfill({ json: CASE });
    if (path === '/documents') return route.fulfill({ json: [] });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && PLACEMENT_CODES[code]) return route.fulfill({ json: PLACEMENT_CODES[code] });
    return route.fallback();
  });
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption('facilitated-meeting-referral');
  await showRail(page, 'Case at a glance');
}

const steps = (page: Page) => page.getByRole('navigation', { name: 'Form steps' });

test('the rail lists the open follow-ups; Start the assessment opens the placement request', async ({
  page,
}) => {
  await open(page);
  await expect(steps(page).getByRole('button')).toHaveCount(3);
  const linked = page.getByRole('heading', { name: 'Linked follow-ups' });
  await expect(linked).toBeVisible();
  const item = (text: string) => page.getByRole('listitem').filter({ hasText: text });
  await expect(item('Placement request')).toContainText('due');
  // The CANS template is not offered on this case: listed without a start button.
  await expect(item('CANS out-of-home (behavioural health entry)')).toBeVisible();
  const start = page.getByRole('button', { name: /^Start the assessment ?: Placement request$/ });
  await expect(start).toBeVisible();
  await expect(page.getByRole('button', { name: /Start the assessment ?: CANS/ })).toHaveCount(0);
  await expectAccessible(page);
  await start.click();
  await expect(steps(page).getByRole('button')).toHaveCount(7);
  await expect(page.getByText(/please verify that all information in the Persons tab/)).toBeVisible();
  await expectAccessible(page);
});
