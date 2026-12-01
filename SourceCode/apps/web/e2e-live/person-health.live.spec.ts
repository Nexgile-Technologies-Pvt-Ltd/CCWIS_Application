import { expect, type Page, test } from '@playwright/test';
import { completeNewPerson } from './add-person';
import {
  acceptedUnsafeSafety,
  assignFromInbox,
  connectNewServiceCase,
  requestCaseConnect,
} from './case-connect-steps';
import {
  addHealthEntry,
  CONSENT_PDF,
  HEALTH_ENTRIES,
  healthSubsection,
  openProfileFromCase,
  openProfileFromSearch,
  today,
} from './health-steps';
import {
  closeOpened,
  localInput,
  PASSWORD,
  randomFamily,
  removalApprover,
  reviewPlacement,
  shot,
  signIn,
} from './live-session';
import {
  addPlacement,
  approveRemovalsOnCase,
  custodyFrom,
  recordCitizenship,
  recordCourtBeforeRemoval,
  recordRemoval,
} from './ooh-steps';
import { assignInDialog, chooseSupervisor } from './pick';
import { completeSdm } from './sdm';

/**
 * Video 10 "Person Card" (spec C-2.5, part B §B3, §B9): the live walk through the real UI on
 * localhost. A placed child (the out-of-home walk's steps 1–7 on one toddler), then the profile
 * opened from the global search and every profile section visited; the profile opened from the
 * case and, in Health, an entry added in every sub-section; the 5-day physical ticks the
 * out-of-home exam schedule and the case rail; a psychotropic medication needs its consent upload,
 * then is refilled, changed and shows its audit log; Hospitalization and the Health Passport inside
 * the sub-menu; the Person Health Summary's search and print. Synthetic users and data only.
 */
const family = randomFamily();
const child = `Juniper ${family}`;
const parent = `Rowan ${family}`;
const PROVIDER = 'SYN Aspen Family Home';
let reportUrl = '';
let investigationUrl = '';
let investigationNumber = '';
let caseUrl = '';
let caseNumber = '';

test.afterEach(closeOpened);
test.describe.configure({ mode: 'serial' });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

const railItem = (page: Page, card: string, item: string) =>
  page.getByRole('region', { name: card }).getByRole('listitem').filter({ hasText: item }).first();

test('video 10 · 1: a toddler is placed in out-of-home care (report, service case, court, removal, placement)', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('education');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Day care');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    ['Juniper', '2024-04-04', 'Alleged victim'],
    ['Rowan', '1990-08-08', 'Alleged maltreator'],
  ] as const) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    await completeNewPerson(page, role, dob);
    await expect(page.getByRole('button', { name: `Remove ${given} ${family}` })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Date of the alleged incident/).fill(today());
  await page.getByLabel(/^Where it happened/).fill('SYN family home');
  await page
    .getByLabel('What the reporter described (required)')
    .fill('SYN narrative: the toddler was left without supervision overnight.');
  await page.getByRole('textbox', { name: /^History Clearance Information/ }).fill('SYN: no prior history.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  await page.getByLabel('Maltreatment type').selectOption('neglect');
  await page.getByLabel('Alleged victim').selectOption({ label: child });
  await page.getByLabel('Alleged maltreator').selectOption({ label: parent });
  await page.getByRole('button', { name: 'Add allegation' }).click();
  await expect(page.getByText('Allegation added.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Inadequate supervision');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();

  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(reportUrl);
  await sup.getByLabel('Pathway').selectOption('ir');
  await sup.getByLabel('Note to the record').fill('SYN: neglect of a toddler; investigation.');
  await sup.getByRole('button', { name: 'Record decision' }).click();
  await assignInDialog(sup);
  await sup.getByRole('button', { name: 'Open the case' }).click();
  await sup.waitForURL(/investigation\/cases\//);
  investigationUrl = sup.url();
  investigationNumber =
    /CPS-\d{2}-\d{5}/.exec(
      (await sup
        .getByText(/^Case CPS-/)
        .first()
        .textContent()) ?? '',
    )?.[0] ?? '';

  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(investigationUrl);
  await worker.getByRole('button', { name: 'Accept the case' }).click();
  await expect(worker.getByText(/^Case accepted\./)).toBeVisible();
  await acceptedUnsafeSafety(worker, sup, investigationUrl, investigationNumber, [child]);
  await requestCaseConnect(worker, investigationUrl);
  const connected = await connectNewServiceCase(sup, investigationNumber);
  caseNumber = connected.caseNumber;
  await connected.dialog.getByRole('button', { name: 'Yes, go and assign' }).click();
  await sup.waitForURL(/\/app\/home\?inbox=service/);
  await assignFromInbox(sup, caseNumber);
  await sup.goto(investigationUrl);
  await sup.getByRole('link', { name: `Service case ${caseNumber}` }).click();
  await sup.waitForURL(/casework\/cases\//);
  caseUrl = sup.url();

  await recordCourtBeforeRemoval(worker, caseUrl, {
    children: [child],
    hearingHoursAgo: 1,
    custodyFrom: custodyFrom(),
  });
  await recordCitizenship(worker, caseUrl, child);
  await recordRemoval(worker, caseUrl, {
    children: [child],
    caregiver: parent,
    removedAt: localInput(6),
    entry: 'foster-home',
    circumstances: ['Neglect'],
    efforts: ['Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made'],
    reasonNotMade: 'imminent-danger',
    saveDisabilities: true,
  });
  const approver = await signIn(browser, removalApprover());
  await approveRemovalsOnCase(approver, caseUrl, 1);
  await addPlacement(worker, caseUrl, {
    children: [child],
    provider: PROVIDER,
    search: { sector: 'public', providerId: 'SYN-PRV-020' },
    structure: 'regular-foster-care',
    relationship: 'non-relative',
    startAt: localInput(5),
    justification: 'SYN: a licensed home near the family.',
  });
  await reviewPlacement(sup, 'Placement', caseNumber, 1);
  await shot(worker, 'v10-01-placed');
});

test('video 10 · 2: the profile opens from the search; every profile section opens', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await openProfileFromSearch(page, child);
  const tabs = page.getByRole('tablist', { name: 'Person profile' }).getByRole('tab');
  const names = await tabs.allTextContents();
  expect(names.join(' ')).toMatch(/Profile/);
  for (const name of [
    'Profile',
    'Address',
    'Living arrangement',
    'Contact info',
    'Health',
    'Education',
    'Employment',
    'Military',
    'Finance',
    'Life skills',
    'NYTD',
  ])
    expect(
      names.some((n) => n.includes(name)),
      name,
    ).toBe(true);
  for (let i = 0; i < (await tabs.count()); i++) {
    await tabs.nth(i).click();
    await expect(page.getByRole('tabpanel').first()).toBeVisible();
  }
  // B3: the five profile fields are on the Profile form.
  await tabs.first().click();
  await page.getByRole('button', { name: 'Change the profile' }).click();
  for (const label of [
    'Is a US citizen?',
    'Primary citizenship',
    'ICWA Status Inquiry',
    'Has the child ever been legally adopted?',
    'Is child ICWA under definition',
  ])
    await expect(page.getByText(label).first()).toBeVisible();
  await shot(page, 'v10-02-profile-sections');
  await page.getByRole('button', { name: 'Cancel' }).first().click();
});

test('video 10 · 3: Health from the case: the sub-menu, an entry in every sub-section, the 5-day physical ticks the checklist', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await openProfileFromCase(page, caseUrl, child);
  await healthSubsection(page, 'Examination');
  await expect(page.getByRole('heading', { name: 'Out-of-home exam schedule' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: '5-day physical' }).first()).not.toContainText(
    'Done',
  );
  await addHealthEntry(page, 'examination', async (p) => {
    await p.locator('#examination-natureOfExam').selectOption('five-day-physical');
    await p.locator('#examination-appointmentOn').fill(today());
    await p.locator('#examination-providerInfo').fill('SYN Pediatric Clinic');
  });
  await expect(
    page.getByRole('table', { name: /^Examination/ }).getByText('SYN Pediatric Clinic'),
  ).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: '5-day physical' }).first()).toContainText(
    'Done',
  );
  await shot(page, 'v10-03-examination');
  for (const e of HEALTH_ENTRIES) {
    await healthSubsection(page, e.tab);
    await addHealthEntry(page, e.item, e.fill);
    await expect(
      page
        .getByRole('table', { name: new RegExp(`^${e.tab.replace(/[/()]/g, '.')}`) })
        .getByText(e.shows)
        .first(),
    ).toBeVisible();
  }
  await healthSubsection(page, 'Hospitalization');
  await expect(page.getByRole('table', { name: 'Hospitalizations' })).toBeVisible();
  await healthSubsection(page, 'Health Passport');
  await expect(page.getByRole('heading', { level: 2, name: 'Health Passport' })).toBeVisible();
  // The case rail: the 5-day physical and Medications items tick from the records (increment 233).
  await page.goto(caseUrl);
  await expect(railItem(page, 'Out-of-home entry checklist', '5-day physical')).toContainText('Done');
  await shot(page, 'v10-04-rail');
});

test('video 10 · 4: a psychotropic medication needs the consent upload; refill, change and the audit log', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await openProfileFromCase(page, caseUrl, child);
  await healthSubsection(page, 'Medication Including Psychotropic');
  await page.getByRole('button', { name: 'Add medication' }).click();
  await page.locator('#medication-medicationName').fill('SYN-med A');
  await page.locator('#medication-dosage').fill('5 mg');
  await page.locator('#medication-frequency').selectOption('once-daily');
  await page.locator('#medication-prescribedOn').fill(today());
  await page.locator('#medication-startedOn').fill(today());
  await page.getByLabel('Psychotropic medication').check();
  await page.locator('#medication-consentBy').selectOption('parent');
  await page.locator('#medication-consentOn').fill(today());
  await page.getByRole('button', { name: 'Save medication' }).click();
  await expect(page.getByText('Enter consent document.').first()).toBeVisible();
  await page.locator('#medication-consentDocumentId').setInputFiles(CONSENT_PDF);
  await expect(page.getByText('syn-consent.pdf uploaded')).toBeVisible();
  await page.getByRole('button', { name: 'Save medication' }).click();
  await expect(page.getByText('Medication saved.').first()).toBeVisible();
  const grid = page.getByRole('table', { name: /^Medication Including Psychotropic/ });
  await expect(grid.getByText('SYN-med A')).toBeVisible();
  await page.getByRole('button', { name: /^View the medication SYN-med A/ }).click();
  await page.getByRole('button', { name: 'Refill this medication' }).click();
  await page.getByLabel(/^Refill date/).fill(today());
  await page.getByLabel('Quantity').fill('30');
  await page.getByRole('button', { name: 'Save the refill' }).click();
  await expect(page.getByText('Refill saved.').first()).toBeVisible();
  await page.getByRole('button', { name: /^View the medication SYN-med A/ }).click();
  await expect(page.getByText(/quantity 30/)).toBeVisible();
  await page.getByRole('button', { name: 'Medication change' }).click();
  await expect(page.getByLabel(/^Why the medication stopped/)).toHaveValue('changed');
  await page.locator('#medication-medicationName').fill('SYN-med B');
  await page.locator('#medication-dosage').fill('2 mg');
  await page.locator('#medication-frequency').selectOption('once-daily');
  await page.locator('#medication-prescribedOn').fill(today());
  await page.locator('#medication-startedOn').fill(today());
  await page.getByRole('button', { name: 'Save medication' }).click();
  await expect(page.getByText('Medication changed.').first()).toBeVisible();
  await expect(grid.getByText('SYN-med B')).toBeVisible();
  await page.getByRole('button', { name: /^View the medication SYN-med A/ }).click();
  await expect(page.getByRole('button', { name: 'Refill this medication' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show the audit log' }).click();
  const log = page.getByRole('table', { name: 'Audit log' });
  await expect(log.getByText('Recorded').first()).toBeVisible();
  await expect(log.getByText(/Discontinued/).first()).toBeVisible();
  await shot(page, 'v10-05-medication');
  await page.goto(caseUrl);
  await expect(railItem(page, 'Ongoing requirements', 'Medications')).toContainText('Done');
});

test('video 10 · 5: the Person Health Summary searches and prints', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.addInitScript(() => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed += 1;
    };
  });
  await openProfileFromCase(page, caseUrl, child);
  await page
    .getByRole('tablist', { name: 'Person profile' })
    .getByRole('tab', { name: 'Health', exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 2, name: 'Person Health Summary' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand all' }).click();
  await expect(page.locator('summary', { hasText: 'Medication Including Psychotropic (2)' })).toBeVisible();
  await page.getByLabel('Show records from').fill(today());
  await page.getByLabel('Search health records').fill('SYN-med B');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('summary', { hasText: 'Medication Including Psychotropic (1)' })).toBeVisible();
  await expect(page.locator('summary', { hasText: 'Examination (0)' })).toBeVisible();
  await page.getByRole('button', { name: 'Print the summary' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed))
    .toBeGreaterThan(0);
  await shot(page, 'v10-06-summary');
});
