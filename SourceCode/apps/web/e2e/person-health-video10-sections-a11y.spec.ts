import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { healthApi, openHealth, sub } from './fixtures-person-health';
import { pickSection } from './sub-sections';

/**
 * Video 10 validation (216–218; spec C-2.5, part B §B9): every other Health screen. Each
 * sub-section opens with its B9 grid columns, its Add form with the required answers marked, and
 * zero WCAG 2.2 AA violations; a saved entry sends the columns at the top level and the rest in
 * `details.<kind>`. Hospitalization and the Health Passport keep working inside the sub-menu.
 * Synthetic data only.
 */
interface Section {
  readonly tab: string;
  readonly columns: readonly string[];
  readonly item: string;
  /** Fill the required answers (ids are `<kind>-<key>`; Yes/No answers are radio groups). */
  readonly fill: (page: Page) => Promise<void>;
  readonly body: Record<string, unknown>;
}

const yes = (page: Page, group: RegExp) =>
  page.getByRole('group', { name: group }).getByLabel('Yes', { exact: true }).check();

const SECTIONS: readonly Section[] = [
  {
    tab: 'Birth/Neonatal Information',
    columns: ['BIRTH WEIGHT (LB)', 'GESTATION (WEEKS)', 'DELIVERY TYPE', 'SUBSTANCE EXPOSED', 'NICU STAY'],
    item: 'birth information',
    fill: async (page) => {
      await page.locator('#birth-recordedOn').fill('2026-10-03');
      await page
        .getByRole('group', { name: /^Prenatally exposed to substances/ })
        .getByLabel('No', { exact: true })
        .check();
    },
    body: { type: 'birth-neonatal', fromOn: '2026-10-03', details: { birth: { substanceExposed: 'no' } } },
  },
  {
    tab: 'Reproductive Health',
    columns: ['DATE', 'CURRENTLY PREGNANT', 'EXPECTED DUE DATE', 'PRENATAL CARE', 'PARENTING'],
    item: 'reproductive health record',
    fill: async (page) => {
      await page.locator('#reproductive-recordedOn').fill('2026-10-03');
      await page
        .getByRole('group', { name: /^Currently pregnant/ })
        .getByLabel('No', { exact: true })
        .check();
    },
    body: {
      type: 'reproductive-health',
      fromOn: '2026-10-03',
      details: { reproductive: { currentlyPregnant: 'no' } },
    },
  },
  {
    tab: 'Immunization',
    columns: ['VACCINE', 'DOSE', 'DATE', 'AGE AT VACCINATION', 'SOURCE', 'STATUS', 'UPDATED ON'],
    item: 'immunization',
    fill: async (page) => {
      await page.locator('#immunization-vaccine').selectOption('dtap');
      await page.locator('#immunization-vaccinatedOn').fill('2026-10-03');
      await page.locator('#immunization-source').selectOption('provider-record');
      await page.locator('#immunization-status').selectOption('completed');
    },
    body: {
      type: 'immunisation',
      fromOn: '2026-10-03',
      details: { immunization: { vaccine: 'dtap', source: 'provider-record', status: 'completed' } },
    },
  },
  {
    tab: 'Behavioral Health/Substance Use',
    columns: ['BEHAVIORAL HEALTH', 'TOBACCO', 'DRUG', 'ALCOHOL USE'],
    item: 'behavioral health record',
    fill: async (page) => {
      await page.locator('#behavioral-behavioralHealth').selectOption('anxiety');
      for (const g of [/^Tobacco/, /^Drug/, /^Alcohol use/])
        await page.getByRole('group', { name: g }).getByLabel('No', { exact: true }).check();
    },
    body: {
      type: 'behavioural-health',
      details: {
        behavioral: { behavioralHealth: 'anxiety', tobaccoUse: 'no', drugUse: 'no', alcoholUse: 'no' },
      },
    },
  },
  {
    tab: 'Disabilities/Special Needs',
    columns: ['DISABILITY', 'DIAGNOSED ON', 'DIAGNOSED BY', 'END DATE'],
    item: 'disability or special need',
    fill: async (page) => {
      await page.locator('#disabilities-afcarsCondition').selectOption('hearing');
    },
    body: { type: 'condition', afcarsCondition: 'hearing', details: { disabilities: {} } },
  },
  {
    tab: 'Family History',
    columns: ['NAME', 'HEALTH PROBLEM', 'DEATH CAUSE'],
    item: 'family history record',
    fill: async (page) => {
      await page.locator('#familyHistory-memberName').fill('SYN Grandparent');
      await page.locator('#familyHistory-healthProblem').fill('Diabetes');
    },
    body: {
      type: 'family-history',
      details: { familyHistory: { memberName: 'SYN Grandparent', healthProblem: 'Diabetes' } },
    },
  },
  {
    tab: 'Feeding Information',
    columns: ['INFO PROVIDED BY', 'FEEDING POSITION', 'DIET TYPE', 'EATER TYPE'],
    item: 'feeding information',
    fill: async (page) => {
      await page.locator('#feeding-infoProvidedBy').fill('SYN Caregiver');
      await page.locator('#feeding-recordedOn').fill('2026-10-03');
      await page.locator('#feeding-dietType').selectOption('formula');
    },
    body: {
      type: 'feeding',
      fromOn: '2026-10-03',
      details: { feeding: { infoProvidedBy: 'SYN Caregiver', dietType: 'formula' } },
    },
  },
  {
    tab: 'Conditions/Disorders',
    columns: ['MEDICAL CONDITION', 'BEGIN', 'END'],
    item: 'condition',
    fill: async (page) => {
      await page.locator('#conditions-medicalCondition').fill('Asthma');
      await page.locator('#conditions-beginOn').fill('2026-10-03');
    },
    body: {
      type: 'condition',
      fromOn: '2026-10-03',
      details: { conditions: { medicalCondition: 'Asthma' } },
    },
  },
  {
    tab: 'Provider Information',
    columns: ['PCP', 'NAME', 'SPECIALTY', 'PHONE', 'EMAIL'],
    item: 'provider',
    fill: async (page) => {
      await yes(page, /^Primary care provider \(PCP\)/);
      await page.locator('#provider-providerName').fill('SYN Family Dental');
      await page.locator('#provider-specialty').selectOption('dentist');
    },
    body: {
      type: 'provider',
      provider: 'SYN Family Dental',
      details: { provider: { pcp: 'yes', specialty: 'dentist' } },
    },
  },
  {
    tab: 'Mobility/Speech',
    columns: ['DATE', 'MOBILITY', 'SPEECH', 'SPEECH THERAPY'],
    item: 'mobility and speech record',
    fill: async (page) => {
      await page.locator('#mobility-recordedOn').fill('2026-10-03');
      await page.locator('#mobility-mobility').selectOption('walks');
      await page.locator('#mobility-speech').selectOption('single-words');
    },
    body: {
      type: 'mobility-speech',
      fromOn: '2026-10-03',
      details: { mobility: { mobility: 'walks', speech: 'single-words' } },
    },
  },
  {
    tab: 'Sleeping',
    columns: ['DATE', 'BEDTIME', 'WAKE TIME', 'NAP TIMES', 'SLEEP ARRANGEMENT'],
    item: 'sleeping record',
    fill: async (page) => {
      await page.locator('#sleeping-recordedOn').fill('2026-10-03');
      await page.locator('#sleeping-napTimes').fill('13:00');
    },
    body: { type: 'sleeping', fromOn: '2026-10-03', details: { sleeping: { napTimes: '13:00' } } },
  },
  {
    tab: 'Elimination',
    columns: ['DATE', 'TOILET TRAINING', 'PATTERN', 'CONCERNS'],
    item: 'elimination record',
    fill: async (page) => {
      await page.locator('#elimination-recordedOn').fill('2026-10-03');
      await page.locator('#elimination-toiletTraining').selectOption('diapers');
    },
    body: {
      type: 'elimination',
      fromOn: '2026-10-03',
      details: { elimination: { toiletTraining: 'diapers' } },
    },
  },
];

for (const s of SECTIONS)
  test(`${s.tab}: the B9 columns, the required answers, and a saved entry`, async ({ page }) => {
    const sent = await healthApi(page);
    await openHealth(page);
    await pickSection(sub(page), 'tab', { name: s.tab, exact: true });
    const grid = page.getByRole('table', { name: new RegExp(`^${s.tab.replace(/[/()]/g, '.')}`) });
    for (const name of s.columns)
      await expect(
        grid.getByRole('columnheader', { name: new RegExp(`^${name.replace(/[()]/g, '.')}`) }).first(),
      ).toBeVisible();
    await page.getByRole('button', { name: `Add ${s.item}` }).click();
    await page.getByRole('button', { name: `Save ${s.item}` }).click();
    await expect(page.getByText(/^Enter .*\.$/).first()).toBeVisible();
    await expectAccessible(page);
    await s.fill(page);
    await page.getByRole('button', { name: `Save ${s.item}` }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]!.body).toEqual(s.body);
  });

test('Hospitalization and the Health Passport inside the sub-menu; the under-5 note', async ({ page }) => {
  await healthApi(page);
  await openHealth(page);
  await pickSection(sub(page), 'tab', { name: 'Hospitalization' });
  await expect(page.getByRole('table', { name: 'Hospitalizations' })).toBeVisible();
  await expectAccessible(page);
  await pickSection(sub(page), 'tab', { name: 'Health Passport' });
  await expect(page.getByRole('heading', { level: 2, name: 'Health Passport' })).toBeVisible();
  await expectAccessible(page);
  // The fixture's person is under 5: feeding carries the note.
  await pickSection(sub(page), 'tab', { name: 'Feeding Information' });
  await expect(page.getByText('A child under 5')).toBeVisible();
});
