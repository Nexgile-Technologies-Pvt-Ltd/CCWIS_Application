import { expect, type Page } from '@playwright/test';

const SAFETY = [
  'Danger to self?',
  'Appearance of mentally impaired?',
  'Danger to worker?',
  'Signs of mental illness?',
];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Increment 149 (CJAMS ADD PERSON INVOLVED): after "Create new person" the intake opens the whole
 * profile. Fills Person Role (in household), the role, and the questions the profile rules require
 * (Gender, Race, Ethnicity, the four safety questions; for a child the adoption, guardianship and
 * ICWA questions, for an adult the marital status), then saves. Synthetic answers only.
 */
export async function completeNewPerson(
  page: Page,
  role: string,
  birthDate: string,
  /** Increment 173: sen ticks Substance exposed newborn (a child under 65 days) with the substance class. */
  options: { duplicateReason?: string; sen?: boolean } = {},
): Promise<void> {
  const add = page.locator('section', { has: page.getByRole('heading', { name: 'Add person involved' }) });
  await add.getByLabel('In household', { exact: true }).check();
  await add.getByLabel(role, { exact: true }).check();
  await add.getByLabel(/^Gender/).selectOption('f');
  await add.getByRole('group', { name: /^Race/ }).getByLabel('White').check();
  await add.getByLabel(/^Ethnicity/).selectOption('unknown');
  for (const q of SAFETY)
    await add
      .getByRole('group', { name: new RegExp(`^${escape(q)}`) })
      .getByLabel('No', { exact: true })
      .check();
  const adult = new Date(Date.now()).getFullYear() - Number(birthDate.slice(0, 4)) > 18;
  if (adult) await add.getByLabel(/^Status/).selectOption('single');
  else {
    await add.getByLabel(/^Has the child ever been legally adopted/).selectOption('no');
    await add.getByLabel(/^Did the child have a prior legal guardianship/).selectOption('no');
    await add.getByLabel(/^ICWA status inquiry/i).selectOption('no');
    await add.getByLabel(/^Is (the )?child ICWA under definition/).selectOption('unknown');
  }
  if (options.sen) {
    await add.getByLabel('Substance exposed newborn').check();
    await add.getByLabel('Substance class (required)').selectOption({ index: 1 });
  }
  await add.getByRole('button', { name: 'Save person' }).click();
  if (options.duplicateReason) {
    await expect(add.getByText('This person may already exist')).toBeVisible();
    await add.getByLabel('Reason for a new record (required)').fill(options.duplicateReason);
    await add.getByRole('button', { name: 'Save person' }).click();
  }
}
