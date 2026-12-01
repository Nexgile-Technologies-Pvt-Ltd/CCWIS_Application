import { writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { completeNewPerson } from './add-person';
import { SHOTS } from './live-session';

/**
 * Steps of the video 1 "CW - CPS IR" live walk (cps-ir-video.live.spec.ts), in the video's order.
 * Synthetic users and data only; the video's people are written as a child (7), a sibling (15) and
 * their mother (38).
 */

/**
 * The fixes of the 2026-11-06 demo validation (branch fix/demo-video1-cps-ir) are checked too. Set
 * VIDEO1_BEFORE_FIXES=1 to walk a stack that does not have them yet (their checks are skipped).
 */
export const WITH_FIXES = process.env['VIDEO1_BEFORE_FIXES'] !== '1';

/** A full-page screenshot and the page's accessibility tree, as the validation evidence. */
export async function evidence(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  writeFileSync(`${SHOTS}/${name}.aria.yml`, await page.locator('body').ariaSnapshot());
}

/** A local date-time for a `datetime-local` input (YYYY-MM-DDTHH:mm), minutes from now. */
export function localDateTime(offsetMinutes = 0): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface Family {
  readonly child: string;
  readonly sibling: string;
  readonly mother: string;
}

export function familyOf(name: string): Family {
  return { child: `Avery ${name}`, sibling: `Hazel ${name}`, mother: `Rowan ${name}` };
}

/**
 * Video 1 @03m40s–13m56s: + NEW INTAKE (Child Protective Services, E-mail), the reporter (education
 * personnel with title and extension), then the three persons through Find Individual and ADD NEW
 * (the mother is head of household), and the relationships.
 */
export async function intakeContactAndPersons(page: Page, name: string, f: Family): Promise<void> {
  await page.goto('/app/intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByRole('radio', { name: 'Child Protective Services' }).check();
  await page.getByRole('radio', { name: 'E-mail' }).check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  await expect(page.getByRole('region', { name: 'Contact details' })).toContainText('E-mail');
  await page.getByLabel('Role (required)').selectOption('education');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Counsellor');
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('SYN Counsellor');
  await page.getByRole('textbox', { name: 'Phone', exact: true }).fill('555-0100');
  await page.getByRole('textbox', { name: 'Extension', exact: true }).fill('12');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    ['Avery', '2019-03-03', 'Alleged victim'],
    ['Hazel', '2011-02-02', 'Alleged victim'],
    ['Rowan', '1988-08-08', 'Alleged maltreator'],
  ] as const) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(name);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    await completeNewPerson(page, role, dob);
    await expect(page.getByRole('button', { name: `Remove ${given} ${name}` })).toBeVisible();
    // Video 1 f0014: the "Identify Active Persons" note after each save.
    await expect(page.getByText('Identify active persons')).toBeVisible();
  }
  // Video 1 A1.127: the reminder to record how the alleged victims and the maltreator are related.
  if (WITH_FIXES)
    await expect(page.getByText(/Please establish relationships between the alleged victim/)).toBeVisible();
  // Video 1 f0014: the mother is the head of household; the header shows her.
  await page.getByRole('checkbox', { name: `Head of household ${f.mother}` }).check();
  await expect(page.getByRole('region', { name: 'Contact details' })).toContainText(f.mother);
  await evidence(page, '01-intake-persons');
  // Video 1 @13m56s: the Relationship tab, relationships relative to the selected person.
  await page.getByRole('tab', { name: 'Relationships' }).click();
  await page.getByRole('radio', { name: f.child }).check();
  for (const [other, type] of [
    [f.mother, 'parent'],
    [f.sibling, 'sibling'],
  ] as const) {
    await page.getByRole('button', { name: `Edit what ${other} is to ${f.child}` }).click();
    await page.getByLabel(new RegExp(`^${other} is the … of`)).selectOption(type);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: `Edit what ${other} is to ${f.child}` })).toBeVisible();
  }
  // The sibling's relationship to the mother too (each alleged victim to the alleged maltreator).
  await page.getByRole('radio', { name: f.sibling }).check();
  await page.getByRole('button', { name: `Edit what ${f.mother} is to ${f.sibling}` }).click();
  await page.getByLabel(new RegExp(`^${f.mother} is the … of`)).selectOption('parent');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: `Edit what ${f.mother} is to ${f.sibling}` })).toBeVisible();
  await evidence(page, '02-intake-relationships');
}
