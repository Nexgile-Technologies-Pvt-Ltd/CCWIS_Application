import { expect, type Locator, type Page } from '@playwright/test';
import { addContactNote } from './contact-note';
import { evidence, type Family, localDateTime } from './cps-ir-video-steps';

/**
 * The case part of the video 1 live walk (v1 @37m–70m): the contact note, SAFE-C and MFIRA, the
 * maltreatment allegation, findings and completion. Synthetic data only.
 */

/**
 * Grid cells save on `change`: fill, then leave the cell so the browser fires it, and let the grid
 * re-render before the next cell (a cell changed before the previous change is drawn starts from the
 * grid's earlier rows and drops it). `again` clears first, so an unchanged text still fires change.
 */
async function fillCell(cell: Locator, value: string, again = false): Promise<void> {
  if (again) {
    await cell.fill('');
    await cell.press('Tab');
    await settle(cell.page());
  }
  await cell.fill(value);
  await cell.press('Tab');
  await settle(cell.page());
}

/** Two animation frames: the app's change detection has drawn what the last event changed. */
const settle = (page: Page) =>
  page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))),
  );

/** A local date (YYYY-MM-DD), days from today. */
const localDate = (days: number) => localDateTime(days * 24 * 60).slice(0, 10);

/**
 * Answers every required group left open in `scope`: Yes/No groups with the given choice (or their
 * first option); "select all that apply" groups with "None of the above" (or their last box, e.g.
 * MFIRA item 16 "Family has housing that is physically safe").
 */
async function answerOpenGroups(scope: Locator, choice = 'No'): Promise<void> {
  const groups = scope.getByRole('group', { name: /\(required\)$/ });
  for (let i = 0; i < (await groups.count()); i++) {
    const g = groups.nth(i);
    const radios = g.getByRole('radio');
    const boxes = g.getByRole('checkbox');
    if (await radios.count()) {
      if (await g.getByRole('radio', { checked: true }).count()) continue;
      const named = g.getByRole('radio', { name: choice, exact: true });
      await ((await named.count()) ? named.first() : radios.first()).check();
    } else if (await boxes.count()) {
      if (await g.getByRole('checkbox', { checked: true }).count()) continue;
      const none = g.getByRole('checkbox', { name: 'None of the above', exact: true });
      await ((await none.count()) ? none.first() : boxes.last()).check();
    }
  }
}

/** Video 1 @37m–42m: Contacts › Notes › Add Notes, the initial face-to-face with the household. */
export async function initialFaceToFace(page: Page, f: Family): Promise<void> {
  await page.getByRole('tab', { name: 'Contacts and visits', exact: true }).click();
  // Video 1 f0132: the Add Notes form (Actions › Add notes), then back to the list.
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Add notes' }).click();
  await expect(page.getByRole('group', { name: /^Involved persons/ })).toBeVisible();
  await evidence(page, '11a-contact-note-form');
  await page.getByRole('button', { name: 'Back' }).click();
  await addContactNote(page, {
    type: 'initial-face-to-face',
    location: 'child-residence',
    seen: [f.child, f.sibling, f.mother],
    subjects: [f.child, f.sibling],
    text: 'SYN initial face to face at the child residence; both children seen.',
  });
  await expect(page.getByText('Total notes count: 1')).toBeVisible();
  await evidence(page, '11-contacts-notes');
}

/**
 * Video 1 @43m22s–51m46s: SAFE-C for both children (one form), danger influences 6 and 12 Yes with
 * comments, the safety plan row for each, the head of household as signer. OOH Q-1 (agency setting,
 * on by default): Case Connect needs an accepted Unsafe SAFE-C, so the signer refuses and "Danger
 * cannot be addressed via Safety Plan" is ticked (the video's form is conditionally safe; see the
 * validation report's question Q-V1-1).
 */
export async function safeC(page: Page, f: Family): Promise<void> {
  await page.getByRole('tab', { name: 'Assessments', exact: true }).click();
  const form = page.getByRole('region', { name: 'New assessment' });
  // The tab opens the generic safety form by default; start SAFE-C once it has (on 8119305c a late
  // default replaced the worker's choice; fixed on this branch in 44301f17).
  await expect(form.getByLabel('Instrument')).toHaveValue('safety');
  await page.getByRole('button', { name: 'Start Safety Assessment', exact: true }).click();
  // The SAFE-C template (safe-c) is the chosen instrument (the generic safety form sits next to it).
  const instrument = form.getByLabel('Instrument');
  await expect(instrument).toHaveValue(/safe-c$/);
  const children = form.getByRole('table', { name: 'Children assessed' });
  for (const [row, child] of [f.child, f.sibling].entries()) {
    await form.getByRole('button', { name: 'ADD ANOTHER', exact: true }).first().click();
    await children.getByLabel(`Child Name, row ${row + 1}`).selectOption({ label: child });
  }
  await form.getByRole('button', { name: 'ADD CAREGIVER', exact: true }).click();
  await form
    .getByRole('table', { name: 'Caregiver(s)' })
    .getByRole('combobox')
    .first()
    .selectOption({ label: f.mother });
  for (const n of [6, 12]) {
    await form
      .getByRole('group', { name: new RegExp(`^${n}\\. `) })
      .getByRole('radio', { name: 'Yes' })
      .check();
    await form.locator(`textarea[id$="-d${n}Comment"]`).fill(`SYN: danger influence ${n} observed.`);
  }
  await answerOpenGroups(form.getByRole('group', { name: 'Section IV: Danger Influences' }));
  // Video 1 f0170: one plan row per danger influence answered Yes, named by the influence number.
  const plan = form.getByRole('table', { name: 'Safety plan', exact: true });
  await evidence(page, '12a-safe-c-plan-grid');
  for (const item of [6, 12]) await fillPlanRow(plan, item);
  const signers = form.getByRole('table', { name: 'Signatures', exact: true });
  // Video 1 f0171: the head of household is the default signer.
  await expect(signers.getByLabel('Name, row 1')).toHaveValue(f.mother);
  await signers.getByLabel('Refuse to Sign, row 1').check();
  await form.getByLabel('Danger cannot be addressed via Safety Plan').check();
  await expect(
    form
      .getByRole('group', { name: 'Danger Influences Identified:' })
      .getByRole('radio', { name: 'Child Is Unsafe' }),
  ).toBeChecked();
  await form.getByRole('textbox', { name: /^Safety Assessment Completion Date Time/ }).fill(localDateTime());
  await evidence(page, '12-safe-c-filled');
  await submitSafeC(page, form, plan);
}

/** The plan grid's required cells for one danger influence (the row is named by its number). */
async function fillPlanRow(plan: Locator, item: number, again = false): Promise<void> {
  await fillCell(
    plan.getByLabel(new RegExp(`^Specific DANGER INFLUENCE.*, item ${item}$`)),
    'SYN: the mother.',
    again,
  );
  await fillCell(
    plan.getByLabel(new RegExp(`^Action Required .*, item ${item}$`)),
    'SYN: relative supervises.',
    again,
  );
  await plan.getByLabel(`Date to be completed, item ${item}`).fill(localDate(7));
  await settle(plan.page());
  await fillCell(plan.getByLabel(`Responsible Parties, item ${item}`), 'SYN mother and relative', again);
  await plan.getByLabel(`Re-evaluation Date, item ${item}`).fill(localDate(14));
  await settle(plan.page());
}

/**
 * Submit; when the form's problem summary still names plan cells (a cell edited while the grid was
 * re-rendering is dropped: see the validation report), fill that row again and resubmit.
 */
async function submitSafeC(page: Page, form: Locator, plan: Locator): Promise<void> {
  const sent = page.getByText(/submitted|sent to (your|the) supervisor/i).first();
  for (let attempt = 0; attempt < 3; attempt++) {
    await form.getByRole('button', { name: 'Submit for approval' }).click();
    const problems = form.getByRole('alert').filter({ hasText: /problems? with this form/ });
    await expect(sent.or(problems)).toBeVisible();
    if (await sent.isVisible()) return;
    const items = new Set<number>();
    for (const text of await problems.getByRole('link').allTextContents()) {
      const m = /^Safety plan, item (\d+),/.exec(text);
      if (m) items.add(Number(m[1]));
    }
    if (!items.size) break;
    for (const item of items) await fillPlanRow(plan, item, true);
  }
  await expect(sent).toBeVisible();
}

/** Video 1 @51m46s–55m24s: MFIRA, the five steps, every index item answered, then Submit. */
export async function mfira(page: Page, f: Family): Promise<void> {
  await page.getByRole('button', { name: 'Start Family Risk Assessment', exact: true }).click();
  const form = page.getByRole('region', { name: 'New assessment' });
  // Video 1 f0188: the member grid is prefilled from the case persons; the mother is the children's
  // primary caregiver.
  const members = form.getByRole('table', { name: 'Household members' });
  await expect(members.getByRole('textbox', { name: /^Name, row/ })).toHaveCount(3);
  for (let row = 1; row <= 3; row++) {
    if ((await members.getByLabel(`Name, row ${row}`).inputValue()) === f.mother) continue;
    await members.getByLabel(`Primary Caregiver, row ${row}`).selectOption({ label: f.mother });
  }
  await evidence(page, '13a-mfira-step-1');
  for (let step = 1; step <= 5; step++) {
    // Answer only the step on screen, once it is drawn (the stepper shows one step at a time).
    const current = form.getByRole('group', { name: new RegExp(`^Step ${step} of 5`) });
    await expect(current).toBeVisible();
    await answerOpenGroups(current);
    if (step === 2) await evidence(page, '13b-mfira-index');
    if (step === 3) await evidence(page, '13c-mfira-scoring');
    if (step < 5) await form.getByRole('button', { name: 'Next' }).click();
  }
  await evidence(page, '13-mfira-approval-step');
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  // Video 1 f0197, f0207: the MFIRA instance is listed in Review (the SAFE-C notice may still show).
  await expect(
    page.getByRole('row', { name: /^CPS-\d{2}-\d{5} Family Risk Assessment.*Review/ }),
  ).toBeVisible();
  await evidence(page, '14-assessments-submitted');
}

/** Video 1 @62m00s–64m36s: the Maltreatment Allegation tab, each allegation recorded. */
export async function recordMaltreatment(page: Page, location: boolean): Promise<void> {
  await page.getByRole('tab', { name: 'Maltreatment allegation', exact: true }).click();
  const items = page.locator('details').filter({ hasText: 'Record maltreatment' });
  // One entry per allegation (two children, one maltreator): wait until both are drawn.
  await expect(items).toHaveCount(2);
  for (let i = 0; i < (await items.count()); i++) {
    await items.nth(i).locator('summary').click();
    const form = items.nth(i).locator('form');
    if (i === 0) await evidence(page, '17a-maltreatment-form');
    // The incident location starts as the intake's (B205, this branch).
    if (location) await expect(form.getByLabel('Incident Location')).toHaveValue('SYN child residence');
    await form.getByLabel(/^Date of Incident: Start Date/).fill('2026-11-01');
    await form.getByLabel(/^Time of Incident/).fill('20:00');
    await form.getByLabel(/^Maltreatment Characteristics Comments/).fill('SYN: no adult at home overnight.');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(items.nth(i).locator('form')).toBeHidden();
  }
  await evidence(page, '17-maltreatment-allegation');
}

/** Video 1 @65m00s–68m12s: Investigation Findings, Indicated for each, the NEGLECT INDICATED pop-up. */
export async function findings(page: Page): Promise<void> {
  // The case view after the maltreatment saves (each save moves the case version on).
  await page.reload();
  await page.getByRole('tab', { name: 'Allegations and findings', exact: true }).click();
  const selects = page.getByLabel('Findings', { exact: true });
  await expect(selects).toHaveCount(2);
  const count = await selects.count();
  for (let i = 0; i < count; i++) {
    await page.getByLabel('Findings', { exact: true }).nth(i).selectOption('indicated');
    const pop = page.getByRole('dialog', { name: /NEGLECT INDICATED/i });
    if (i === 0) await evidence(page, '18a-finding-dialog');
    // Video 1 f0250: the statutory elements; "Harm to a child" ticked, each description written.
    await pop.getByRole('checkbox', { name: 'Harm to a child', exact: true }).check();
    const boxes = pop.getByRole('textbox');
    for (let b = 0; b < (await boxes.count()); b++)
      if ((await boxes.nth(b).isEditable()) && !(await boxes.nth(b).inputValue()))
        await boxes.nth(b).fill('SYN: the children were left without an adult overnight.');
    await pop.getByRole('button', { name: 'Save' }).click();
    await expect(pop).toBeHidden();
    await expect(page.getByText('Investigation findings saved successfully!').first()).toBeVisible();
  }
  await evidence(page, '18-findings');
}
