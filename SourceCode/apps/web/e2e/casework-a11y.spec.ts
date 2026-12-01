import { expect, test } from '@playwright/test';
import { SERVICE_CASE_NEW, SERVICE_CASE_OPEN } from './fixtures-casework';
import { SERVICE_CASE_NO_PLAN, SERVICE_CASE_PLAN_PENDING } from './fixtures-service-plan';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { placementTab, startPlacement } from './fixtures-ooh-228';
import { KIN_CASE } from './fixtures-kinship';
import { SEN_CASE } from './fixtures-sen';
import { ADOPTION_FINALISED } from './fixtures-adoption';
import { mockApi } from './mock-api';
import { SERVICE_LOG_VIEW } from './fixtures-service-log-237';
import { expectAccessible } from './axe';
import { showRail } from './rail';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/** Service case screens (increment 7): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('service case list with cases waiting for a family worker', async ({ page }) => {
  await page.goto('/app/casework');
  await expect(page.getByRole('link', { name: 'SVC-26-00002' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Not assigned' })).toBeVisible();
  await expectAccessible(page);
});

test('a case waiting for a family worker offers the assignment', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_NEW.id}`);
  await expect(page.getByRole('heading', { name: 'Assign a family worker' })).toBeVisible();
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await expect(page.getByText('No service plan yet.')).toBeVisible();
  await expectAccessible(page);
});

test('an open case shows the plan tree, candidacy, checks and closure', async ({ page }) => {
  // Six tabs and five axe scans: over 30 s when the whole suite runs in parallel.
  test.slow();
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  // Increment 199: below 1280px the rail starts collapsed; open it to check what it shows.
  await showRail(page, 'Case at a glance');
  await expect(page.getByText('In-home services period ends')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  // Increment 125 (CJAMS): the decision history (History tab since increment 127) and the Relationships tab.
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Decision history' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN: record who was present.' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Relationships' }).click();
  await expect(page.getByText(/Showing relationships with/)).toBeVisible();
  await expect(page.getByText('Biological parent').first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Overview' }).click();
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await expect(page.getByText('SYN: attend a weekly parenting group').first()).toBeVisible();
  // Increment 236 (B12): the paper plane sends the version; disabled until the checks are met.
  await expect(page.getByRole('button', { name: /^Send SPLAN- .* to supervisor$/ })).toBeDisabled();
  // Increment 123 (CJAMS): action details, the Add Action fields and the versions grid.
  // Increment 236 (B12): the action grid and the B12 action labels.
  await expect(
    page.getByRole('table', { name: 'Actions under SYN: calmer evenings at home' }).getByRole('row'),
  ).toHaveCount(2);
  const addAction = page.getByRole('group', { name: /^New action under/ });
  await expect(addAction.getByLabel(/^Person Responsible/)).toBeVisible();
  await expect(addAction.getByLabel(/^End Date/)).toBeVisible();
  await expect(addAction.getByRole('group', { name: /^Persons Benefiting/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Service plan versions' })).toBeVisible();
  // Increment 151 (CJAMS versions grid): SPLAN name, persons benefiting, signatures, Delete on the draft.
  await expect(page.getByRole('rowheader', { name: /^SPLAN- \d{2}\/\d{2}\/\d{4}/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Delete version SPLAN-/ })).toBeVisible();
  await expect(page.getByText('Candidacy determination for every child on the case')).toBeVisible();
  await expectAccessible(page);
  // Increment 92 (CJAMS): plan details, goal progress and per-child candidacy (236: on the plan card).
  await expect(page.getByLabel('Goal progress')).toBeVisible();
  // Increment 151 (CJAMS): instructions, the goal list with a status, candidacy texts and History.
  await expect(page.getByText(/^Please select a GOAL and click save icon\./)).toBeVisible();
  await expect(page.getByLabel(/^Select the goal/)).toContainText('Parenting youth needs are met');
  await expect(page.getByLabel(/^Status/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Candidacy Determination' })).toBeVisible();
  await expect(page.getByText(/Answer Y or N$/)).toBeVisible();
  await expect(page.getByText(/absent effective preventive services the plan is placement/)).toBeVisible();
  await expect(page.getByLabel(/^Determination for /).first()).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Other' })).toBeDisabled();
  await page.getByLabel(/^EBP Referral Made\?/).selectOption('yes');
  await page.getByLabel(/^EBP Utilization\?/).selectOption('not-utilized');
  await expect(page.getByLabel(/^Reason/)).toBeVisible();
  // Increment 236: the plan card has a History too; this is the candidacy's.
  await page
    .getByRole('region', { name: 'Candidacy Determination' })
    .getByRole('button', { name: 'History' })
    .click();
  await expect(page.getByRole('table', { name: 'Candidacy determination history' })).toContainText(
    'Prior Child Welfare Experience',
  );
  // Increment 95 (CJAMS): signatures on the version, visitation plans and the supervisor to send to.
  await expect(page.getByRole('heading', { name: 'Signatures on version 1' })).toBeVisible();
  await expect(page.getByText('Refused to sign').first()).toBeVisible();
  await page.getByLabel(/^How/).selectOption('drawn');
  await expect(page.getByRole('img', { name: 'Signature drawing area' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Visitation plans' })).toBeVisible();
  await expect(page.getByText(/with SYN Parent · Weekly/)).toBeVisible();
  // Increment 236: the supervisor is chosen in the routing grid behind the paper plane.
  await expect(page.getByRole('heading', { name: 'Ready to send' })).toBeVisible();
  await expectAccessible(page);
  // Increment 93 (CJAMS): the service agreement, the service log, confirming people and the closure decision.
  await page.getByRole('tab', { name: 'Service agreement' }).click();
  await expect(page.getByRole('heading', { name: 'Service agreement' })).toBeVisible();
  // Increment 156: the agreements grid; the draft opens with Edit.
  await page.getByRole('button', { name: /^Edit the agreement of/ }).click();
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  // The assessments grid (increment 205): the result in the first cell, the status ("Review") in its own column.
  await expect(page.getByRole('row', { name: /Result: moderate.*Review/ })).toBeVisible();
  await expect(page.getByLabel('Assessment to complete')).toContainText('Family Risk Assessment');
  // Increment 124: what is due, a returned assessment to change, and the answers for review.
  await expect(page.getByRole('list', { name: 'Due' })).toContainText(/Due by/);
  await expect(page.getByText('SYN: record who was present.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Change and send again/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^View Family Risk Assessment/ })).toBeVisible();
  await expectAccessible(page);
  // Increment 237 (B13): the service log grid, read from its own endpoint.
  await page.route('**/api/v1/casework/cases/*/service-logs', (r) => r.fulfill({ json: SERVICE_LOG_VIEW }));
  await page.getByRole('tab', { name: 'Service log' }).click();
  await expect(page.getByRole('cell', { name: 'SYN-VND-237A' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New service' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByRole('button', { name: /^Confirm/ })).toHaveCount(1);
  // Increment 99 (CJAMS case Persons): add someone, or record that someone left the household.
  await page.getByRole('button', { name: 'Left the household Avery Testcase' }).click();
  await expect(page.getByLabel('Why they left the household')).toBeVisible();
  await page.getByRole('button', { name: 'Add a person' }).click();
  await expect(page.getByRole('heading', { name: 'Add a person to the case' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('1 of 1 without actual dates')).toBeVisible();
  await page.getByRole('tab', { name: 'Closure' }).click();
  // Increment 156 (CJAMS DECISION tab): ADD opens Status/Decision.
  await expect(page.getByRole('heading', { name: 'Decision', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('#sd-dec')).toContainText('Close and transfer');
  await expectAccessible(page);
});

test('increment 285 (ADR-014): the retired Assistance tab is gone; Payments stays with the subsidy tabs', async ({
  page,
}) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await expect(page.getByRole('tab', { name: 'Assistance', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Payments', exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('a child in care shows the removal, hearing findings, placements and the next steps', async ({
  page,
}) => {
  // Many tabs, each checked with axe (increment 150 added the notes grid steps).
  test.slow();
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  // Increment 25: the ICWA badge and a missing identifier for the child in care.
  await expect(page.getByText('ICWA', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Missing:\s*Medicaid number/)).toBeVisible();
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await expect(page.getByRole('heading', { name: /Avery Testcase · removal 1/ })).toBeVisible();
  // Increment 26: shelter findings from the court order; the 15-of-22-months rule.
  await expect(page.getByText(/From the court order of/)).toBeVisible();
  // Increment 34: the sex trafficking facts of the removal (AFCARS (d)(5)–(d)(6)).
  await expect(page.getByRole('group', { name: 'Victim of sex trafficking' })).toBeVisible();
  await expect(page.getByText(/file a termination of parental rights petition/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Exit from care' })).toBeVisible();
  // Increment 228: placements, plans and living arrangements are on the Placement tab.
  await placementTab(page);
  // Increment 28: the out-of-home placement plan, a draft without signatures.
  await expect(page.getByRole('group', { name: 'Signatures' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete the plan' })).toBeDisabled();
  // Increment 27: a living arrangement waiting for the supervisor (increment 229: in the child's grid).
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: /Runaway or missing/ })
      .filter({ hasText: 'Review' })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN Kinship Home Aspen', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: /Child moved to another placement/ })).toBeVisible();
  // Increment 176: the placement row actions (increment 228: in the row's details).
  await page.getByRole('button', { name: /^View Placement · Relative Foster Care/ }).click();
  await page.getByText('Exit this placement').click();
  await expect(page.getByRole('group', { name: 'Placement exit' })).toBeVisible();
  await page.getByText('Edit this placement').first().click();
  await page.getByText('Void this placement').first().click();
  await expect(page.getByRole('group', { name: 'Create a living arrangement' })).toBeVisible();
  await page
    .getByRole('group', { name: 'Create a living arrangement' })
    .getByLabel(/^Type/)
    .selectOption('er-medical');
  await expect(page.getByRole('group', { name: 'Hospitalization' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Missing-child report' })).toBeVisible();
  // Increment 176: the CJAMS Add Provider form (increment 228: after + Add and the chooser).
  await startPlacement(page, 'Avery Testcase');
  // Increment 243 (B6): the search first; Choose in the needs match opens the Add Provider form.
  await expect(page.getByRole('group', { name: 'Search provider' })).toBeVisible();
  await page.getByText('Find a placement').click();
  await expect(page.getByRole('cell', { name: /Provisional licence: relatives only/ })).toBeVisible();
  await page.getByRole('button', { name: 'Choose SYN Foster Home Oak' }).click();
  await expect(page.getByRole('group', { name: 'Create a placement for Avery Testcase' })).toBeVisible();
  await expect(page.getByLabel(/approve this provider as an exception/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'End: Runaway or missing' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  // Increment 241 (spec part B §B2): the petition grid, and Update in the hearing grid.
  await expect(
    page.getByRole('cell', { name: /Dependency petition \(child in need of assistance\)/ }),
  ).toBeVisible();
  await courtTab(page, 'Hearing Details');
  await page.getByRole('button', { name: /^Update the adjudicatory hearing/ }).click();
  await expect(page.getByRole('group', { name: /Update the adjudicatory hearing/ })).toBeVisible();
  // Increment 177: the hearing details and the next hearing block (241: Concluded, then Yes).
  await page.getByLabel(/^Hearing status/).selectOption('held');
  await page
    .getByRole('group', { name: 'Is there another court hearing scheduled?' })
    .getByLabel('Yes')
    .check();
  await expect(page.getByLabel(/Next hearing type/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Cancel' }).first().click();
  await courtTab(page, 'Court Order');
  await page.getByRole('button', { name: /Record the order/ }).click();
  const order = page.getByRole('group', { name: /Order of the review hearing/ });
  await order.getByLabel('TPR Granted').check();
  await order.getByLabel('Reasonable efforts were not made to prevent removal').check();
  await expect(order.getByLabel(/I confirm the court found no reasonable efforts/)).toBeVisible();
  await order.getByLabel(/I confirm the court found/).check();
  await order.getByLabel(/^Removal episode/).selectOption('e1');
  await order.getByLabel(/^Court order details/).fill('SYN: details');
  await order.getByRole('button', { name: 'Save the order' }).click();
  await expect(page.getByText('Save this court order?')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await courtTab(page, 'TPR');
  await page.getByRole('button', { name: /^Record the appeal/ }).click();
  // Increment 267's closed TPR detail dialog has a checkbox with the same label.
  await page.getByLabel('Termination appealed').locator('visible=true').check();
  await expect(page.getByLabel(/^Appeal date/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Contacts' }).click();
  await expect(page.getByText('Visited, in the residence')).toBeVisible();
  // Increment 150: the CJAMS notes grid; the addendum shows in the Notes dialog.
  await expect(page.getByText('Total notes count: 2')).toBeVisible();
  await page.getByRole('button', { name: 'Notes of contact K2000002' }).click();
  await expect(page.getByText(/SYN addendum: the visit moved to Thursday/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Add notes' }).click();
  await expect(page.getByRole('heading', { name: 'Add notes' })).toBeVisible();
  await expect(page.getByText('Service case', { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('tab', { name: 'Permanency' }).click();
  await expect(page.getByRole('heading', { name: /Avery Testcase · version 1/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Review the plan' })).toBeVisible();
  // Increment 26: the court set a different goal.
  await expect(page.getByText('The court set a different goal')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Adoption' }).click();
  await expect(page.getByRole('heading', { name: /In the pre-adoptive home/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Finalise the adoption/ })).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Withdraw the adoption plan' })).toBeVisible();
  // Increment 38: the adoptive family facts for AFCARS (h).
  await expect(page.getByRole('group', { name: 'Adoptive family (federal reporting)' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'ICWA' }).click();
  await expect(page.getByText('Reason to know: treat as an Indian child')).toBeVisible();
  await expect(page.getByRole('button', { name: /Send the determination to my supervisor/ })).toBeEnabled();
  await expect(page.getByText('Waiting for the court')).toBeVisible();
  await expect(page.getByRole('group', { name: /Objections and the court/ })).toBeVisible();
  // Increment 79 (Q22-1): records shared with the tribe; the placement record is ready to share.
  await expect(page.getByRole('heading', { name: 'Records shared with the tribe' })).toBeVisible();
  // Increment 80 (Q22-3): a MIFPA notice with the written notice still to record.
  await expect(page.getByRole('heading', { name: 'MIFPA notices to the tribe' })).toBeVisible();
  await expect(page.getByLabel('Written notice sent at')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Record what was shared' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'A tribe asks for records' })).toBeVisible();
  await page.getByRole('button', { name: 'Record an inquiry' }).click();
  await expect(page.getByRole('group', { name: 'Inquiry' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Closure' }).click();
  // Increment 156: the DECISION tab (the checklist shows what still blocks closing).
  await expect(page.getByText('No status or decision requested yet.')).toBeVisible();
  await expectAccessible(page);
});

test('an open case without removals offers to record one', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await expect(page.getByRole('group', { name: 'Record a removal' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Circumstances At Removal (required)' })).toBeVisible();
  // Increment 176: each circumstance is answered Applies or Does not Apply; the disability block opens.
  // Increment 242 (B4): Does not Apply by default; the diagnosed question is Select Disability / none apply.
  await expect(page.getByRole('group', { name: 'Neglect' }).getByLabel('Does not Apply')).toBeChecked();
  await page.getByRole('radio', { name: 'Select Disability' }).check();
  await page
    .getByRole('group', { name: 'Attention deficit hyperactivity disorder' })
    .getByLabel('Yes')
    .check();
  await expect(page.getByLabel(/Start or diagnosis date/)).toBeVisible();
  // The shelter authorization is its own sub-section (B4).
  await page.getByRole('tab', { name: 'Shelter Authorization' }).click();
  await page
    .getByRole('group', { name: /Shelter Authorization completed\?/ })
    .getByLabel('Yes')
    .check();
  await expect(page.getByRole('group', { name: /Completed by/ })).toBeVisible();
  await expectAccessible(page);
});

test('a substance-exposed newborn case shows the Plan of Safe Care', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SEN_CASE.id}`);
  await page.getByRole('tab', { name: 'Plan of Safe Care' }).click();
  await expect(page.getByRole('heading', { name: /version 1/ })).toBeVisible();
  await expect(page.getByText('Refer for a full substance use assessment').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  await expectAccessible(page);
});

test('increment 151: an in-home services case offers the Plan of Safe Care (CJAMS POSC)', async ({
  page,
}) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Plan of Safe Care' }).click();
  await expect(page.getByRole('tab', { name: 'Plan of Safe Care' })).toHaveAttribute('aria-selected', 'true');
  await expectAccessible(page);
});

test('increment 151: Add Service Plan asks the name, dates and persons benefiting', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_NO_PLAN.id}`);
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await page.getByRole('button', { name: 'Add service plan' }).click();
  await expect(page.getByText('Please fill CANS-F/CANS assessment')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByText('Please enter Service Plan Name (Format: Last Name Family Service Plan)'),
  ).toBeVisible();
  await expect(page.getByText('Please select Start Date')).toBeVisible();
  await expect(page.getByText('Please select End Date')).toBeVisible();
  await expect(page.getByText('Please select Persons Benefiting')).toBeVisible();
  await expectAccessible(page);
});

test('increment 151: the supervisor captures signatures on a pending version', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_PLAN_PENDING.id}`);
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await expect(page.getByRole('button', { name: 'Record the signature' })).toBeVisible();
  await expectAccessible(page);
});

test('a kinship navigation case shows its program and what changing it needs', async ({ page }) => {
  await page.goto(`/app/casework/cases/${KIN_CASE.id}`);
  await expect(page.getByRole('heading', { name: 'Program', exact: true })).toBeVisible();
  // Increment 25: a kinship case shows only its own tabs.
  await expect(page.getByRole('tab', { name: 'Removal and placement' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Court' })).toHaveCount(0);
  await expect(
    page.getByText('Attempted or Completed Kinship Navigation Services Contact Note'),
  ).toBeVisible();
  // Increment 190 (KIN-40): the CJAMS checklist message and the service-log item.
  await expect(page.getByText(/All unchecked items must be completed for program assignment/)).toBeVisible();
  await expect(page.getByText(/All Service Logs for Persons with Kinship Navigation/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change the program' })).toBeDisabled();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await expect(page.getByText(/actions that reach them, then the/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Candidacy determination' })).toHaveCount(0);
});

test('break the link: a finalised adoption links to the Break the link step (increment 283); a sealed case says so', async ({
  page,
}) => {
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/adoptions`, (route) =>
    route.fulfill({ json: [ADOPTION_FINALISED] }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Adoption' }).click();
  await expect(page.getByRole('heading', { name: 'Break the link' })).toBeVisible();
  await expect(page.getByText(/Break the link is not started/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open break the link' })).toHaveAttribute(
    'href',
    new RegExp(`/adoption/${ADOPTION_FINALISED.id}/break-the-link$`),
  );
  await expectAccessible(page);
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}`, (route) =>
    route.fulfill({ json: { ...SERVICE_CASE_IN_CARE, sealed: true } }),
  );
  await page.reload();
  await expect(page.getByText('Sealed record')).toBeVisible();
  await expectAccessible(page);
});

test('guardianship: a plan in progress shows the guardian, the steps and the GAP prerequisites', async ({
  page,
}) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Guardianship' }).click();
  await expect(page.getByRole('heading', { name: 'Guardianship', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Guardian and steps' })).toBeVisible();
  // Increment 270 (Q6): no Finalise button; saving the closing checklist grants the guardianship.
  await expect(page.getByRole('button', { name: 'Finalise the guardianship' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Open the closing checklist/ })).toBeVisible();
  // Increment 268: the tab lists the planning steps; the checklists are on the planning page.
  await expect(page.getByRole('navigation', { name: /^Guardianship planning steps for/ })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: /^Open guardianship planning/ }).click();
  await expect(page.getByRole('region', { name: 'Guardianship application' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Guardianship planning steps' })
    .getByRole('link', { name: /Closing checklist/ })
    .click();
  await expect(page.getByRole('button', { name: 'Save the closing checklist' })).toBeDisabled();
  await expectAccessible(page);
});

test('purchases: the approval chain of a waiting request, an authorization number and the request form', async ({
  page,
}) => {
  // Increment 238: the waiting level's decision asks who it goes to next.
  await page.route('**/api/v1/finance/purchase-authorizations/*/next-approvers', (route) =>
    route.fulfill({ json: { level: 'payment', approvers: [] } }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Purchases' }).click();
  await expect(page.getByRole('heading', { name: 'Purchases', exact: true })).toBeVisible();
  await expect(page.getByText('Funding approval: waiting')).toBeVisible();
  await expect(page.getByText('PA-26-00001').first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Add new purchase authorization' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
  await expectAccessible(page);
});

test('provider expenses: the approval chain of a waiting expense and the request form', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Provider expenses' }).click();
  await expect(page.getByRole('heading', { name: 'Provider expenses', exact: true })).toBeVisible();
  await expect(page.getByText('Finance review: waiting')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Request a provider expense' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
  await expectAccessible(page);
});
