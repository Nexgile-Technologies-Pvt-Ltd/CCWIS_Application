import { expect, test } from '@playwright/test';
import { addContactNote } from './contact-note';
import {
  activatePersons,
  addFamily,
  approveAndAssign,
  type InHomeFamily,
  maintainChildEducation,
  maintainParent,
  recordRelationship,
  recordRequest,
  startRequest,
  submitRequest,
} from './in-home-steps';
import {
  approveServicePlan,
  buildServicePlan,
  closeCase,
  safetyAssessment,
  sendServicePlan,
  serviceAgreement,
} from './in-home-plan-steps';
import { closeOpened, PASSWORD, randomFamily, shot, signIn } from './live-session';

/**
 * Demo validation (2026-11-06), video 3 "Request for Services / In-Home Services", start to finish on
 * the local stack: the intake worker's request (reporter, quick card, the whole ADD PERSON INVOLVED
 * profile, relationship, The request, Decision, Supervisor List); the supervisor's approval with the
 * Assign Service Case dialog (Program Area and Sub Area); the family worker's program assignments,
 * address, phone and education, the contact note, the service plan (supervisor signature and
 * approval), the service agreement, the SAFE-C, and the DECISION tab closure the supervisor approves.
 * Synthetic users; the password comes from the git-ignored .env.
 */
test.afterEach(closeOpened);
// Each stage is a long walk through several screens on the shared stack: five minutes each.
test.describe.configure({ mode: 'serial', timeout: 300_000 });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

const family = randomFamily();
const f: InHomeFamily = { family, parent: `Casey ${family}`, child: `Jamie ${family}` };
let reportUrl = '';
let reportNumber = '';
let caseUrl = '';
let caseNumber = '';

test('video 3 · 1: the intake worker records the request for services', async ({ browser }) => {
  const page = await signIn(browser, 'syn.intake');
  // f0001: My Intakes with its Narrative column and the New intake button.
  await page.goto('/app/intake');
  await expect(page.getByRole('columnheader', { name: 'Narrative' })).toBeVisible();
  reportUrl = await startRequest(page, f);
  reportNumber = /IR-\d{2}-\d{5}/.exec((await page.locator('main').textContent()) ?? '')?.[0] ?? '';
  expect(reportNumber).not.toBe('');
  await addFamily(page, f);
  await recordRelationship(page, f);
  await recordRequest(page);
  await shot(page, 'v3-01-decision');
  await submitRequest(page);
});

test('video 3 · 2: the supervisor approves and assigns the service case', async ({ browser }) => {
  const sup = await signIn(browser, 'syn.supervisor');
  ({ caseUrl, caseNumber } = await approveAndAssign(sup, reportUrl, reportNumber));
  // f0065: the case banner and SUMMARY as the request opened it.
  const header = sup.getByRole('region', { name: `Case ${caseNumber}` });
  await expect(header).toContainText('Family worker');
  await expect(header).toContainText('Reviewer');
  await expect(header).toContainText('Open / In progress');
  await expect(sup.getByText('Request for Services').first()).toBeVisible();
  await expect(sup.getByText('In-home services · Services to families and children')).toBeVisible();
  await expect(sup.getByText('Danger to worker')).toBeVisible();
  await shot(sup, 'v3-02-case-opened');
});

test('video 3 · 3: the family worker activates the persons and maintains them', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  // f0063: the worker's My Service Case grid lists the new case (mockups 2026-11-06: on My Cases).
  await page.goto('/app/my-cases');
  await page.getByRole('button', { name: /^My Service Case/ }).click();
  const widget = page.getByRole('region', { name: /^My Service Case/ });
  await expect(widget.getByRole('columnheader', { name: 'Program area' })).toBeVisible();
  await page.goto(caseUrl);
  await activatePersons(page, f);
  await shot(page, 'v3-03-active-persons');
  await maintainParent(page, caseUrl, f);
  await maintainChildEducation(page, caseUrl, f);
  // f0095–f0097: a contact note with the CJAMS fields, then the notes grid.
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Contacts', exact: true }).click();
  await addContactNote(page, {
    type: 'face-to-face',
    purpose: 'Biological family visits',
    location: 'family-home',
    seen: [f.parent, f.child],
    subjects: [f.child],
    text: 'SYN: first home visit; the family talked about what would help.',
  });
  await expect(page.getByText('Total notes count: 1')).toBeVisible();
  await expect(page.getByRole('row', { name: /Contact ID: CN-/ })).toContainText('Biological family visits');
  await shot(page, 'v3-04-notes');
});

test('video 3 · 4: the service plan is built, signed by the supervisor and approved', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await buildServicePlan(page, f);
  await sendServicePlan(page);
  await shot(page, 'v3-05-plan-sent');
  const sup = await signIn(browser, 'syn.supervisor');
  await approveServicePlan(sup, caseUrl, caseNumber);
  await shot(sup, 'v3-06-plan-approved');
});

test('video 3 · 5: the service agreement and the SAFE-C are approved', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  const sup = await signIn(browser, 'syn.supervisor');
  await serviceAgreement(page, sup, caseUrl, caseNumber);
  await shot(page, 'v3-07-agreement');
  await safetyAssessment(page, sup, caseUrl, caseNumber, f);
  await shot(page, 'v3-08-safe-c');
});

test('video 3 · 6: the worker requests closure on the DECISION tab and the supervisor approves', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  const sup = await signIn(browser, 'syn.supervisor');
  await closeCase(page, sup, caseUrl, f);
  await shot(sup, 'v3-09-closed');
});
