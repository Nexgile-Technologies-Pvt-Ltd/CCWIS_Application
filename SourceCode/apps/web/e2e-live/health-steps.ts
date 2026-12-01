import { expect, type Page } from '@playwright/test';
import { pickSection } from '../e2e/sub-sections';
import { agencyDay } from './live-session';

/**
 * Video 10 validation (spec C-2.5, part B §B9): the Person profile › Health steps the live walk
 * takes. Each sub-section's Add form draws its fields from the shared definition: an input's id is
 * `<kind>-<key>`, a Yes/No answer is a radio group named by its label. Synthetic data only.
 */

/** Opens a person's profile from a case page by the name link (the person card, C-1.3). */
export async function openProfileFromCase(page: Page, caseUrl: string, person: string): Promise<void> {
  await page.goto(caseUrl);
  await page.getByRole('link', { name: person }).first().click();
  await page.waitForURL(/app\/persons\//);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(person);
}

/** Opens a person's profile from the global search (the index may lag a new person by a little). */
export async function openProfileFromSearch(page: Page, person: string): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt++) {
    await page.goto('/app/home');
    await page.getByRole('search', { name: 'Global search' }).getByLabel('Search all records').fill(person);
    await page.getByRole('button', { name: 'Find records' }).click();
    await page.waitForURL(/app\/search/);
    const link = page.getByRole('link', { name: person }).first();
    // isVisible() does not wait; waitFor gives the results time to load.
    const listed = await link
      .waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (listed) {
      await link.click();
      await page.waitForURL(/app\/persons\//);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(person);
      return;
    }
    await page.waitForTimeout(5_000);
  }
  throw new Error(`The search never listed ${person}`);
}

/** Opens the Health tab of the profile the page shows, then a sub-section of its sub-menu. */
export async function healthSubsection(page: Page, name: string): Promise<void> {
  const profile = page.getByRole('tablist', { name: 'Person profile' });
  if (
    !(await page
      .getByRole('tablist', { name: 'Health sub-sections' })
      .isVisible()
      .catch(() => false))
  )
    await profile.getByRole('tab', { name: 'Health', exact: true }).click();
  await pickSection(page.getByRole('tablist', { name: 'Health sub-sections' }), 'tab', { name, exact: true });
}

export const yes = (page: Page, group: RegExp, answer: 'Yes' | 'No' = 'Yes') =>
  page.getByRole('group', { name: group }).getByLabel(answer, { exact: true }).check();

/** Add <item>, fill the answers, Save <item>, and wait for "<Item> saved." */
export async function addHealthEntry(
  page: Page,
  item: string,
  fill: (page: Page) => Promise<void>,
): Promise<void> {
  await page.getByRole('button', { name: `Add ${item}` }).click();
  await fill(page);
  await page.getByRole('button', { name: `Save ${item}` }).click();
  await expect(
    page.getByText(`${item.charAt(0).toUpperCase()}${item.slice(1)} saved.`).first(),
  ).toBeVisible();
}

/** One entry per sub-section (the sub-menu label, the item noun, and the required answers). */
export interface HealthEntry {
  readonly tab: string;
  readonly item: string;
  readonly fill: (page: Page) => Promise<void>;
  /** A grid cell the saved entry shows. */
  readonly shows: string | RegExp;
}

export const today = () => agencyDay(0);

export const HEALTH_ENTRIES: readonly HealthEntry[] = [
  {
    tab: 'Birth/Neonatal Information',
    item: 'birth information',
    fill: async (page) => {
      await page.locator('#birth-recordedOn').fill(today());
      await page.locator('#birth-birthWeightLb').fill('7');
      await yes(page, /^Prenatally exposed to substances/, 'No');
    },
    shows: '7',
  },
  {
    tab: 'Reproductive Health',
    item: 'reproductive health record',
    fill: async (page) => {
      await page.locator('#reproductive-recordedOn').fill(today());
      await yes(page, /^Currently pregnant/, 'No');
    },
    shows: 'No',
  },
  {
    tab: 'Immunization',
    item: 'immunization',
    fill: async (page) => {
      await page.locator('#immunization-vaccine').selectOption('dtap');
      await page.locator('#immunization-dose').fill('1');
      await page.locator('#immunization-vaccinatedOn').fill(today());
      await page.locator('#immunization-source').selectOption('provider-record');
      await page.locator('#immunization-status').selectOption('completed');
    },
    shows: /DTaP/,
  },
  {
    tab: 'Behavioral Health/Substance Use',
    item: 'behavioral health record',
    fill: async (page) => {
      await page.locator('#behavioral-behavioralHealth').selectOption('anxiety');
      for (const g of [/^Tobacco/, /^Drug/, /^Alcohol use/]) await yes(page, g, 'No');
    },
    shows: 'Anxiety',
  },
  {
    tab: 'Disabilities/Special Needs',
    item: 'disability or special need',
    fill: async (page) => {
      await page.locator('#disabilities-afcarsCondition').selectOption('hearing');
    },
    shows: /Hearing/,
  },
  {
    tab: 'Family History',
    item: 'family history record',
    fill: async (page) => {
      await page.locator('#familyHistory-memberName').fill('SYN Grandparent');
      await page.locator('#familyHistory-healthProblem').fill('Diabetes');
    },
    shows: 'SYN Grandparent',
  },
  {
    tab: 'Feeding Information',
    item: 'feeding information',
    fill: async (page) => {
      await page.locator('#feeding-infoProvidedBy').fill('SYN Caregiver');
      await page.locator('#feeding-recordedOn').fill(today());
      await page.locator('#feeding-dietType').selectOption('formula');
    },
    shows: 'SYN Caregiver',
  },
  {
    tab: 'Insurance Information',
    item: 'insurance',
    fill: async (page) => {
      await page.locator('#insurance-insuranceType').selectOption('medical-assistance');
      await page.locator('#insurance-plan').fill('SYN State Medical Assistance');
      await page.locator('#insurance-startOn').fill(today());
    },
    shows: 'SYN State Medical Assistance',
  },
  {
    tab: 'Conditions/Disorders',
    item: 'condition',
    fill: async (page) => {
      await page.locator('#conditions-medicalCondition').fill('Asthma');
      await page.locator('#conditions-beginOn').fill(today());
    },
    shows: 'Asthma',
  },
  {
    tab: 'Provider Information',
    item: 'provider',
    fill: async (page) => {
      await yes(page, /^Primary care provider \(PCP\)/);
      await page.locator('#provider-providerName').fill('SYN Family Dental');
      await page.locator('#provider-specialty').selectOption('dentist');
    },
    shows: 'SYN Family Dental',
  },
  {
    tab: 'Mobility/Speech',
    item: 'mobility and speech record',
    fill: async (page) => {
      await page.locator('#mobility-recordedOn').fill(today());
      await page.locator('#mobility-mobility').selectOption('walks');
      await page.locator('#mobility-speech').selectOption('single-words');
    },
    shows: 'Single words',
  },
  {
    tab: 'Sleeping',
    item: 'sleeping record',
    fill: async (page) => {
      await page.locator('#sleeping-recordedOn').fill(today());
      await page.locator('#sleeping-napTimes').fill('13:00 and 16:00');
    },
    shows: '13:00 and 16:00',
  },
  {
    tab: 'Elimination',
    item: 'elimination record',
    fill: async (page) => {
      await page.locator('#elimination-recordedOn').fill(today());
      await page.locator('#elimination-toiletTraining').selectOption('diapers');
    },
    shows: 'Diapers',
  },
];

/** A synthetic PDF for the psychotropic consent upload. */
export const CONSENT_PDF = {
  name: 'syn-consent.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\nSYN synthetic informed consent for the live walk\n%%EOF\n'),
};
