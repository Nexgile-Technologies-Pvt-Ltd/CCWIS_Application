import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { CASE } from './fixtures-cps-ir';
import { SCREENING_CODES, SCREENING_CPS_CASE, SCREENING_FORMS, screeningContext } from './fixtures-screening';
import { mockApi } from './mock-api';

/**
 * Demo validation, video 9 (A-4, B-15): the CPS case opens its generic safety assessment by itself.
 * When the worker starts another instrument before that form has loaded, the late safety form must
 * not land under the worker's choice (before the fix the exit survey showed "Submit for approval"
 * and the route select, and would have been saved as a safety assessment). Synthetic data only.
 */
test.skip(({ viewport }) => (viewport?.width ?? 1280) < 768, 'desktop and tablet only');

test('a slow starting form does not replace the instrument the worker chose', async ({ page }) => {
  const safety = (CASE.assessmentCatalogue as { template: string }[]).find((e) => e.template === 'safety');
  const catalogue = [...SCREENING_CPS_CASE.assessmentCatalogue, safety];
  let releaseSafety: () => void = () => undefined;
  const safetyHeld = new Promise<void>((r) => (releaseSafety = r));
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/work/forms/cps-ir.safety-assessment') {
      await safetyHeld;
      return route.fallback();
    }
    const form = /^\/work\/forms\/(.+)$/.exec(path)?.[1];
    if (form && SCREENING_FORMS[form]) return route.fulfill({ json: SCREENING_FORMS[form] });
    if (path === `/investigation/cases/${CASE.id}/assessment-context`)
      return route.fulfill({ json: screeningContext(CASE.id, 'investigation.case') });
    if (path === `/investigation/cases/${CASE.id}`)
      return route.fulfill({ json: { ...SCREENING_CPS_CASE, assessmentCatalogue: catalogue } });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && SCREENING_CODES[code]) return route.fulfill({ json: SCREENING_CODES[code] });
    return route.fallback();
  });
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption('ready-by-21-exit-survey');
  await expect(page.getByText('Exit survey data is a secure, on-line database')).toBeVisible();
  // The safety form the page asked for first arrives after the worker's choice.
  releaseSafety();
  await page.waitForTimeout(1000);
  await expect(page.getByLabel('Instrument')).toHaveValue('ready-by-21-exit-survey');
  await expect(page.getByText('Exit survey data is a secure, on-line database')).toBeVisible();
  await expect(page.getByLabel('Route to supervisor')).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Form actions' }).getByRole('button', { name: 'Save and complete' }),
  ).toBeVisible();
  await expectAccessible(page);
});
