import { type Browser, expect, type Locator, type Page } from '@playwright/test';
import { agencyDay, caseTab, isoDay, signIn } from './live-session';
import type { PlansCase } from './ooh-plans-services';
import { pickWorker } from './pick';
import { pickSection } from '../e2e/sub-sections';

/**
 * Demo validation of video 15 (OOH-47 to OOH-49, B14): the youth transition plan of a youth 14 or
 * over, every section saved with its toast, the YTP meeting with both signatures, Send For Approval
 * to a chosen supervisor (Pending, Submission Date), the supervisor's approval ("Please confirm
 * decision : Approved", Approved, Approval Date) and Copy Version (a new Draft that keeps the
 * answers). Synthetic data only.
 */
const SECTIONS = 'Youth transition plan sections';

function ytpRegion(page: Page): Locator {
  return page.getByRole('region', { name: 'Youth Transition Plan' });
}

async function openYtp(page: Page, c: PlansCase): Promise<Locator> {
  await caseTab(page, c.caseUrl, 'Service log');
  const ytp = ytpRegion(page);
  await pickWorker(ytp.locator('#ytp-youth'), c.youth);
  return ytp;
}

async function section(ytp: Locator, name: string): Promise<Locator> {
  await pickSection(ytp.getByRole('tablist', { name: SECTIONS }), 'tab', { name });
  return ytp.getByRole('tabpanel');
}

async function saved(ytp: Locator, panel: Locator, toast: string): Promise<void> {
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(ytp.getByText(toast).first()).toBeVisible();
}

/** Draws a short stroke on a signature pad (role img, "<label> drawing area"). */
async function sign(page: Page, panel: Locator, label: string): Promise<void> {
  const pad = panel.getByRole('img', { name: `${label} drawing area`, exact: true });
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (!box) throw new Error(`No signature pad for ${label}`);
  await page.mouse.move(box.x + 20, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 70, { steps: 8 });
  await page.mouse.move(box.x + 220, box.y + 40, { steps: 8 });
  await page.mouse.up();
}

const yes = (panel: Locator, legend: RegExp) =>
  panel.getByRole('group', { name: legend }).getByLabel('Yes', { exact: true });

/**
 * OOH-47: the age rule for the younger child; +Youth Transition Plan, the version generation
 * filters (Period Range), Create, the confirmation, "YTP created successfully"; the version is
 * selected and titled "My Youth Transition Plan & Meeting Summary".
 */
export async function createYtp(page: Page, c: PlansCase): Promise<void> {
  await caseTab(page, c.caseUrl, 'Service log');
  const ytp = ytpRegion(page);
  const who = ytp.locator('#ytp-youth');
  await pickWorker(who, c.younger);
  await expect(ytp.getByText(/A youth transition plan is for youth 14 and over/)).toBeVisible();
  await expect(ytp.getByRole('button', { name: '+Youth Transition Plan' })).toHaveCount(0);
  await pickWorker(who, c.youth);
  const list0 = ytp.getByRole('table', { name: 'Youth transition plans' });
  // A resumed run (OOH_WALK_RESUME) may find this youth's Draft from an interrupted run.
  if (await list0.getByRole('row').filter({ hasText: 'Draft' }).count()) return;
  await ytp.getByRole('button', { name: '+Youth Transition Plan' }).click();
  const filters = ytp.getByRole('group', { name: 'Youth Transition Plan Version Generation Filters' });
  await expect(filters.getByRole('radiogroup', { name: 'Range' })).toBeVisible();
  // Period Range is the default choice; the time frames are the case plan's.
  const period = filters.getByRole('radio', { name: /period/i }).first();
  await expect(period).toBeChecked({ timeout: 15_000 });
  await ytp.getByRole('button', { name: 'Create', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Create youth transition plan' })
    .getByRole('button', { name: 'Yes, create' })
    .click();
  await expect(ytp.getByText('YTP created successfully').first()).toBeVisible();
  await expect(
    ytp.getByRole('heading', { name: 'My Youth Transition Plan & Meeting Summary' }),
  ).toBeVisible();
  const list = ytp.getByRole('table', { name: 'Youth transition plans' });
  await expect(list.getByRole('row').filter({ hasText: c.youth })).toContainText('Draft');
  for (const h of [
    'Select Plan',
    'Child Name',
    'Creation Date',
    'Start Date',
    'End Date',
    'Status',
    'Action',
  ])
    await expect(list.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
}

/** OOH-48: every section, each with its own Save and toast; info icons mark automatic answers. */
export async function fillYtpSections(page: Page, c: PlansCase): Promise<void> {
  const ytp = await openYtp(page, c);
  let panel = await section(ytp, 'SUMMARY');
  // Age, DOB and Gender Identity are automatic: shown read-only with their data source.
  await expect(panel.getByRole('button', { name: 'Data source: Age', exact: true })).toBeVisible();
  await panel.getByRole('textbox', { name: /^Date of Meeting/ }).fill(agencyDay(0));
  await panel.getByRole('textbox', { name: /^Youth's Name/ }).fill(c.youth);
  await panel
    .getByRole('textbox', { name: /^YOUTH'S DREAMS\/PASSIONS & GOALS/ })
    .fill('SYN: to study nursing.');
  await panel
    .getByRole('textbox', { name: /^AGENDA ITEMS & TOPICS DISCUSSED/ })
    .fill('SYN: school, driving, savings.');
  await saved(ytp, panel, 'Summary details entered successfully');

  panel = await section(ytp, 'EDUCATION');
  await saved(ytp, panel, 'Education Goal is required');
  await panel.getByRole('textbox', { name: /^Education Goal/ }).fill('SYN: finish high school on time.');
  await yes(panel, /^Attending More School After High School\?/).check();
  await panel
    .getByRole('group', { name: /^If Yes, I have applied for/ })
    .getByLabel('FAFSA')
    .check();
  await saved(ytp, panel, 'Education details entered successfully');

  panel = await section(ytp, 'EMPLOYMENT');
  await panel
    .getByRole('textbox', { name: /^Employment & Career Goal/ })
    .fill('SYN: a part-time job this summer.');
  await panel
    .getByRole('group', { name: /^Attending a Job Readiness Program\?/ })
    .getByLabel('No', { exact: true })
    .check();
  await panel
    .getByRole('group', { name: /^Attending a Vocational School or Apprenticeship\?/ })
    .getByLabel('No', { exact: true })
    .check();
  await saved(ytp, panel, 'Employment details entered successfully');

  panel = await section(ytp, 'TRANSPORTATION');
  await panel
    .getByRole('group', { name: /^My current mode\(s\) of transportation/ })
    .getByLabel('Public Transportation')
    .check();
  await panel
    .getByRole('group', { name: /^Driver's license status/ })
    .getByLabel('Have Permit')
    .check();
  await saved(ytp, panel, 'Transportation entered successfully');

  panel = await section(ytp, 'DOCUMENTATION');
  await expect(panel.getByRole('columnheader', { name: 'OFFICIAL DOCUMENTS' })).toBeVisible();
  await expect(panel.getByRole('row', { name: /^Birth Certificate/ })).toBeVisible();
  await expect(panel.getByRole('row', { name: /^Foster Care Verification Letter/ })).toBeVisible();
  await saved(ytp, panel, 'Documentation details entered successfully');

  panel = await section(ytp, 'FINANCIAL EMPOWERMENT');
  await panel.getByRole('textbox', { name: /^Bank Name/ }).fill('SYN Community Bank');
  await panel.getByRole('textbox', { name: /^Savings for exiting foster care: Goal \$/ }).fill('2500');
  await panel.getByRole('textbox', { name: /^Amount Currently Saved/ }).fill('400.50');
  await yes(panel, /^Monthly Budget Created/).check();
  await yes(panel, /^Credit Reviewed/).check();
  await panel.getByRole('textbox', { name: /^Date Reviewed/ }).fill(agencyDay(3));
  await saved(ytp, panel, 'Financial details entered successfully');

  panel = await section(ytp, 'SAFE & STABLE Housing');
  await panel
    .getByRole('textbox', { name: /^Housing plan for after exit foster care/ })
    .fill('SYN: stay with the aunt.');
  await saved(ytp, panel, 'Housing details entered successfully');

  panel = await section(ytp, 'Community, Culture & Social Life');
  await panel.getByRole('textbox', { name: /^Goal/ }).first().fill('SYN: join the school robotics club.');
  await saved(ytp, panel, 'Community details entered successfully');

  panel = await section(ytp, 'SELF-CARE & HEALTH');
  // Health information comes from the person record (automatic, sensitive).
  await expect(
    panel.getByRole('button', { name: 'Data source: Health information', exact: true }),
  ).toBeVisible();
  await panel.getByRole('textbox', { name: /^Date of last appointment/ }).fill(agencyDay(10));
  await saved(ytp, panel, 'Health details entered successfully');

  panel = await section(ytp, 'PERMANENT & SUPPORTIVE CONNECTIONS');
  // The primary permanency plan is automatic: the approved plan of the youth.
  await expect(panel.getByText('Reunification').first()).toBeVisible();
  await panel.getByRole('textbox', { name: /^Notes/ }).fill('SYN: weekly calls with the grandmother.');
  await saved(ytp, panel, 'Connections details entered successfully');

  panel = await section(ytp, 'YTP MEETING');
  await panel.getByRole('textbox', { name: /^YTP Meeting Facilitated By/ }).fill('SYN Case Worker');
  await yes(panel, /^Was next YTP Meeting Scheduled\?/).check();
  await panel.getByRole('textbox', { name: /^Date of the Next YTP Meeting/ }).fill(isoDay(90));
  // The sign dates are required with the video's messages.
  await sign(page, panel, 'Signature');
  await sign(page, panel, 'Caseworker Signature');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByText('Please enter valid Youth Sign Date').first()).toBeVisible();
  await expect(panel.getByText('Please enter valid Caseworker Sign Date').first()).toBeVisible();
  await panel.getByRole('textbox', { name: /^Youth Sign Date/ }).fill(agencyDay(0));
  await panel.getByRole('textbox', { name: /^Caseworker Sign Date/ }).fill(agencyDay(0));
  await saved(ytp, panel, 'YTP Meeting details entered successfully');
  await expect(panel.getByRole('columnheader', { name: 'DOCUMENT NAME' })).toBeVisible();
}

/** OOH-49: Send For Approval to a supervisor → Pending with a Submission Date; the toast. */
export async function sendYtp(page: Page, c: PlansCase): Promise<void> {
  const ytp = await openYtp(page, c);
  await ytp.getByRole('button', { name: 'Send For Approval' }).first().click();
  const send = ytp.getByRole('group', { name: 'Send For Approval' });
  await send.getByLabel(/^Supervisor/).selectOption({ label: 'SYN Case Supervisor' });
  await send.getByRole('button', { name: 'Send For Approval' }).click();
  await expect(ytp.getByText('YTP submitted successfully').first()).toBeVisible();
  const list = ytp.getByRole('table', { name: 'Youth transition plans' });
  await expect(list.getByRole('row').filter({ hasText: c.youth })).toContainText('Pending');
  await expect(ytp.getByText('Submission Date').locator('..')).toContainText(/\d/);
}

/** OOH-49: the supervisor approves on the case: "Please confirm decision : Approved", Approved, Approval Date. */
export async function approveYtp(browser: Browser, c: PlansCase): Promise<void> {
  const sup = await signIn(browser, 'syn.supervisor');
  const ytp = await openYtp(sup, c);
  const decision = ytp.getByRole('group', { name: 'Supervisor decision' });
  await decision.getByRole('button', { name: 'Approve' }).click();
  const confirm = sup.getByRole('dialog', { name: 'Confirm decision' });
  await expect(confirm.getByText('Please confirm decision : Approved')).toBeVisible();
  await confirm.getByRole('button', { name: 'Yes' }).click();
  await expect(ytp.getByText('YTP approved successfully').first()).toBeVisible();
  const list = ytp.getByRole('table', { name: 'Youth transition plans' });
  await expect(list.getByRole('row').filter({ hasText: c.youth })).toContainText('Approved');
  await expect(ytp.getByText('Approval Date').locator('..')).toContainText(/\d/);
}

/** OOH-49: Copy Version after the confirmation; the copy is a new Draft that keeps the answers. */
export async function copyYtp(page: Page, c: PlansCase): Promise<void> {
  const ytp = await openYtp(page, c);
  await ytp
    .getByRole('button', { name: /^Copy Version/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Copy Version' });
  await expect(dialog.getByText(/Are you sure you want to create a new copy of version/)).toBeVisible();
  await dialog.getByRole('button', { name: 'YES' }).click();
  await expect(ytp.getByText('YTP copied successfully').first()).toBeVisible();
  const list = ytp.getByRole('table', { name: 'Youth transition plans' });
  await expect(list.getByRole('row').filter({ hasText: c.youth })).toHaveCount(2);
  await expect(list.getByRole('row').filter({ hasText: 'Draft' })).toHaveCount(1);
  await expect(ytp.getByText(/^Copied from/).locator('..')).toContainText('Version 1');
  const panel = await section(ytp, 'EDUCATION');
  await expect(panel.getByRole('textbox', { name: /^Education Goal/ })).toHaveValue(
    'SYN: finish high school on time.',
  );
}
