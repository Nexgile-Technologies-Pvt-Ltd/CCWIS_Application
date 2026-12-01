import { type Browser, expect } from '@playwright/test';
import { addContactNote } from './contact-note';
import { approveOne, localInput, shot, signIn } from './live-session';
import { goByMainNav } from './nav';
import type { RemovalWalk } from './removal-walk';

/**
 * Increment 232: the removal walk's record steps (documents and signatures, QA review, AFCARS, the
 * monthly contact, the person profile, ICWA), split out of removal.live.spec.ts. Synthetic data only.
 */

/** documents and signatures: a placement agreement is uploaded, signed typed and drawn, and executed (increments 68–70). */
export async function documentsAndSignatures(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl, caseNumber } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Documents and signatures' }).click();
  // Increment 141: the shared upload dialog.
  await page.getByRole('button', { name: 'Upload a document' }).click();
  const upload = page.getByRole('dialog', { name: 'Upload a document' });
  await upload.getByLabel('File (required)').setInputFiles({
    name: 'syn-placement-agreement.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(`%PDF-1.4\nSYN placement agreement for Rowan ${family}\n%%EOF\n`),
  });
  await upload.getByLabel('Title (required)').fill(`SYN placement agreement ${family}`);
  await upload.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByText('Document uploaded and checked.')).toBeVisible();
  const prepare = page.getByRole('group', { name: 'Prepare a document for signature' });
  await prepare.getByLabel('Document').selectOption({ label: `SYN placement agreement ${family}` });
  await prepare.getByLabel('Child').selectOption({ label: `Rowan ${family}` });
  await prepare.getByLabel('Envelope title').fill(`SYN placement agreement ${family}`);
  const first = prepare.getByRole('group', { name: 'Signer 1' });
  await first.getByLabel('Role').selectOption('parent');
  await first.getByLabel('Name').fill('SYN Morgan Parent');
  await prepare.getByRole('button', { name: 'Add a signer' }).click();
  const second = prepare.getByRole('group', { name: 'Signer 2' });
  await second.getByLabel('Role').selectOption('worker');
  await second.getByLabel('Name').fill('SYN Case Worker');
  await prepare.getByRole('button', { name: 'Prepare the envelope' }).click();
  await expect(page.getByText('Envelope prepared.')).toBeVisible();
  await page.getByRole('button', { name: `Send for signature SYN placement agreement ${family}` }).click();
  await expect(page.getByText('Envelope sent for signature.')).toBeVisible();
  // The parent signs with a typed name; the worker draws.
  const parent = page.getByRole('group', { name: 'Signature of SYN Morgan Parent' });
  await parent.getByLabel('How the signer was identified').selectOption('photo-id');
  await parent.getByLabel('Signer types their name').fill('SYN Morgan Parent');
  await parent.getByRole('checkbox').check();
  await parent.getByRole('button', { name: 'Record the signature' }).click();
  await expect(page.getByText('SYN Morgan Parent signed.')).toBeVisible();
  const worker = page.getByRole('group', { name: 'Signature of SYN Case Worker' });
  await worker.getByLabel('How the signer was identified').selectOption('known-to-worker');
  await worker.getByLabel('Signer types their name').fill('SYN Case Worker');
  await worker.getByLabel('Drawn signature').check();
  const pad = page.getByRole('img', { name: 'Signature drawing area for SYN Case Worker' });
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 70);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 40, { steps: 8 });
  await page.mouse.move(box.x + 220, box.y + 90, { steps: 8 });
  await page.mouse.up();
  await worker.getByRole('checkbox', { name: /confirms/ }).check();
  await worker.getByRole('button', { name: 'Record the signature' }).click();
  await expect(page.getByText('SYN Case Worker signed.')).toBeVisible();
  await shot(page, 'esign-01-signed');
  await approveOne(await signIn(browser, 'syn.supervisor'), 'Execute signed document', caseNumber);
  await page.reload();
  await page.getByRole('tab', { name: 'Documents and signatures' }).click();
  const executed = page.locator('article').filter({ hasText: `SYN placement agreement ${family}` });
  await expect(executed.getByText(/^Executed$/).first()).toBeVisible();
  await shot(page, 'esign-02-executed');
  // Increment 76 (Q70-1): the printable signature certificate, re-verified against the stored file.
  await executed.getByRole('link', { name: 'Signature certificate' }).click();
  await expect(page.getByRole('heading', { name: 'Certificate of electronic signature' })).toBeVisible();
  await expect(page.getByText('Unchanged since the envelope was made')).toBeVisible();
  await shot(page, 'esign-03-certificate');
}

/** QA case review: the QA lead samples one open case, assigns it, reviews it with the instrument and submits it (increments 52, 163). */
export async function qaCaseReview(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family } = w;
  const qa = await signIn(browser, 'syn.qa');
  await goByMainNav(qa, 'QA reviews');
  const form = qa.getByRole('group', { name: 'New review cycle' });
  await form.getByLabel('Name').fill(`SYN review ${family}`);
  await form.getByLabel('Sample size').fill('1');
  await qa.getByRole('button', { name: 'Create the cycle' }).click();
  await qa.getByRole('link', { name: `SYN review ${family}` }).click();
  await qa.getByRole('button', { name: 'Draw the sample' }).click();
  await expect(qa.getByText(/Sample drawn from \d+ eligible case/)).toBeVisible();
  // Q52-2 (increment 63): the reviewer reads the sampled case while the cycle is open.
  const cycleUrl = qa.url();
  await qa.getByRole('link', { name: /^Open the case SVC-/ }).click();
  await expect(qa.getByRole('heading', { level: 1 })).toContainText(/SVC-\d{2}-\d{5}/);
  await shot(qa, 'qa-00-sampled-case');
  await qa.goto(cycleUrl);
  // Increment 163: the lead assigns the reviewer (here, themselves), who completes the CFSR-structured
  // instrument and submits it; approval needs a second QA supervisor (not the reviewer).
  await qa.getByLabel(/^Reviewer for SVC-/).selectOption({ label: 'SYN AFCARS Data Lead' });
  await qa.getByRole('button', { name: /^Assign SVC-/ }).click();
  await expect(qa.getByText(/assigned to SYN AFCARS Data Lead/)).toBeVisible();
  await qa.getByRole('link', { name: /^Open the review of SVC-/ }).click();
  await qa.getByLabel('Overall outcome').selectOption('meets');
  // Items that do not apply to the case are shown as not applicable and have no choice.
  for (const strength of await qa.getByRole('radio', { name: 'Strength' }).all()) await strength.check();
  await qa.getByLabel('Summary of findings').fill('SYN: practice meets standards; visits to watch.');
  await qa.getByRole('button', { name: 'Save as draft' }).click();
  await expect(qa.getByText('Draft saved.')).toBeVisible();
  await qa.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(qa.getByText('Review sent to the QA supervisor.')).toBeVisible();
  await expect(qa.getByRole('region', { name: 'Outcome ratings of this review' })).toBeVisible();
  await shot(qa, 'qa-01-submitted');
}

/** AFCARS: the data lead generates the period file, reviews it and sends it; the director approves (increment 31). */
export async function afcarsFile(browser: Browser, _w: RemovalWalk): Promise<void> {
  const lead = await signIn(browser, 'syn.qa');
  await goByMainNav(lead, 'AFCARS');
  await lead.getByRole('button', { name: 'Generate the file' }).click();
  await expect(lead.getByText(/File generated with \d+ record/)).toBeVisible();
  await lead.getByRole('table').getByRole('link').first().click();
  await expect(lead.getByRole('heading', { name: 'Data quality by element' })).toBeVisible();
  await expect(lead.getByRole('heading', { name: 'Elements not collected yet' })).toBeVisible();
  const period =
    (await lead.getByRole('heading', { level: 1 }).textContent())?.match(/\d{4}-\d{2}/)?.[0] ?? '';
  await shot(lead, 'afcars-01-file');
  await lead.getByRole('button', { name: 'Send for approval' }).click();
  await expect(lead.getByText('File sent for approval.')).toBeVisible();
  const director = await signIn(browser, 'syn.director');
  await approveOne(director, 'AFCARS file', period);
  // Increment 57: the XML file needs the agency's AFCARS codes, which this local agency has not set.
  await lead.reload();
  await lead.getByRole('button', { name: 'Download the XML file' }).click();
  await expect(lead.getByText(/Set the agency's AFCARS codes first/)).toBeVisible();
}

/** contacts: a face-to-face visit in the residence meets the monthly visit; a correction. */
export async function monthlyContact(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  // Increment 20: the 60-day case plan is due after the approved removal.
  await expect(page.getByText(/Case plan due after removal/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Contacts' }).click();
  await expect(page.getByText('Not visited yet this month')).toBeVisible();
  // Increment 150: the CJAMS Add Notes form (Actions menu, required fields, rich-text notes).
  await addContactNote(page, {
    type: 'face-to-face',
    purpose: 'Caseworker visit with the child',
    seen: [`Rowan ${family}`],
    subjects: [`Rowan ${family}`],
    extras: ['The child was seen alone', 'The visit was where the child lives'],
    text: 'SYN: the child showed their room and talked about school.',
  });
  await expect(page.getByText('Visited, in the residence')).toBeVisible();
  // The author edits the note within the window (the CJAMS pencil), saved with its version.
  await page
    .getByRole('button', { name: /^Edit contact/ })
    .first()
    .click();
  await page.getByRole('textbox', { name: 'Notes' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' SYN: and the new school.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Contact details saved successfully!').first()).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page
    .getByRole('button', { name: /^Notes of contact/ })
    .first()
    .click();
  await expect(page.getByText(/and the new school/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();
  await shot(page, 'contacts-01-visit');
}

/** person profile: the child’s details, address history, identifier and health. */
export async function personProfile(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page
    .getByRole('link', { name: `Rowan ${family}` })
    .first()
    .click();
  await page.waitForURL(/app\/persons\//);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Rowan ${family}`);
  // Increment 149: the whole CJAMS profile in one form (the child's required answers came at intake).
  await page.getByRole('button', { name: 'Change the profile' }).click();
  await page.getByLabel('Primary language').selectOption('spanish');
  await page.getByLabel('Needs an interpreter').check();
  await page.getByLabel(/^Ethnicity/).selectOption('hispanic');
  await page.getByRole('button', { name: 'Save the profile' }).click();
  await expect(page.getByText('Person record saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Add identifier' }).click();
  await page.getByLabel(/^Type/).selectOption('medicaid');
  await page.getByLabel(/^Number/).fill('SYN00012345');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Identifier saved.')).toBeVisible();
  await expect(page.getByText('•••• 2345').first()).toBeVisible();
  await page.getByRole('button', { name: /^Show the number/ }).click();
  await expect(page.getByText('SYN00012345')).toBeVisible();
  await page.getByRole('tab', { name: 'Address', exact: true }).click();
  await page.getByRole('button', { name: 'Add address' }).click();
  // Increment 149 (CJAMS Add New Address): State*, Zip Code* and "Known danger at address?*".
  await page.getByLabel(/^Address type/).selectOption('family-friend-home');
  await page.getByLabel(/^Address line 1/).fill('5 SYN Kinship Lane');
  await page.getByLabel(/^State/).selectOption('MN');
  await page.getByLabel(/^City/).fill('SYN Town');
  await page.getByLabel(/^Zip code/).fill('55101');
  await page.getByLabel(/^Known danger at address/).selectOption('no');
  await page.getByLabel(/^Start date/).fill(localInput(2).slice(0, 10));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Address saved.')).toBeVisible();
  await page.getByRole('tab', { name: 'Health' }).click();
  await page.getByRole('button', { name: 'Add health record' }).click();
  await page.getByLabel(/^Type/).selectOption('immunisation');
  await page.getByLabel(/^Description/).fill('SYN: routine immunisations up to date');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Health record saved.')).toBeVisible();
  await shot(page, 'person-01-health');
}

/** ICWA: inquiry gives reason to know; affiliation and determination; the supervisor confirms. */
export async function icwaDetermination(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'ICWA' }).click();
  await page.getByRole('button', { name: 'Record an inquiry' }).click();
  const inquiry = page.getByRole('group', { name: 'Inquiry' });
  await inquiry.getByLabel(/Who was asked/).selectOption('parent');
  await inquiry.getByLabel(/^Answer/).selectOption('reason-to-know');
  await inquiry.getByLabel(/Tribe named/).selectOption('syn-tribe-a');
  await inquiry.getByRole('button', { name: 'Save the inquiry' }).click();
  await expect(page.getByText('Inquiry recorded.')).toBeVisible();
  await expect(page.getByText('Reason to know: treat as an Indian child')).toBeVisible();
  await page.getByRole('button', { name: 'Record tribal affiliation' }).click();
  const aff = page.getByRole('group', { name: 'Tribal affiliation' });
  await aff.getByLabel(/^Tribe/).selectOption('syn-tribe-a');
  await aff.getByLabel(/^Affiliation/).selectOption('claimed');
  await aff.getByLabel(/^Source/).fill('SYN: parent at inquiry');
  await aff.getByRole('button', { name: 'Save the affiliation' }).click();
  await expect(page.getByText('Tribal affiliation recorded.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Record a determination' }).click();
  const det = page.getByRole('group', { name: 'Determination' });
  await det.getByLabel(/child's tribe/).selectOption('syn-tribe-a');
  await det.getByLabel(/^Basis/).fill('SYN: parent reports membership; tribe to confirm.');
  await det.getByRole('button', { name: 'Save the determination' }).click();
  await expect(page.getByText('Provisional determination recorded.')).toBeVisible();
  await page.getByRole('button', { name: /Send the determination to my supervisor/ }).click();
  await expect(page.getByText('Determination sent to your supervisor.')).toBeVisible();
  await shot(page, 'icwa-01-determination');
  // Increment 22: the tribe asks for a transfer of jurisdiction.
  const transfer = page.getByRole('group', { name: 'Record a transfer request' });
  await transfer.getByLabel(/^Tribe/).selectOption('syn-tribe-a');
  await transfer.getByLabel(/^Asked by/).selectOption('tribe');
  await transfer.getByRole('button', { name: 'Record the request' }).click();
  await expect(page.getByText('Transfer request recorded.')).toBeVisible();
  await expect(page.getByText('Waiting for the court')).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(`Rowan ${family}`);
  const button = sup.getByRole('button', {
    name: new RegExp(`^Approve ICWA determination · Rowan ${family}$`),
  });
  await expect(button).toHaveCount(1);
  await button.click();
  await sup.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(button).toHaveCount(0);
}
