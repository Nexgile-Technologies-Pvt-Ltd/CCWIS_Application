import { type Browser, expect } from '@playwright/test';
import { approveOne, caseTab, localInput, removalTab, shot, signIn } from './live-session';
import { goByMainNav } from './nav';
import type { RemovalWalk } from './removal-walk';

/**
 * Increment 232: the removal walk's later service steps (adoption, placement plan, subsidy payments, provider
 * expenses, ICPC both ways, credit checks), split out of removal.live.spec.ts. Synthetic data only.
 */

/** adoption: with adoption as the concurrent goal, the family is found and selected. */
export async function startAdoption(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Adoption' }).click();
  await page.getByLabel(/^Child/).selectOption({ label: `Rowan ${family}` });
  await page.getByRole('button', { name: 'Start the adoption' }).click();
  await expect(page.getByText(/^Adoption started. /)).toBeVisible();
  const day = (n: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
      new Date(Date.now() - n * 86_400_000),
    );
  await page.getByLabel('Diligent relative search completed on').fill(day(3));
  await page.getByLabel('Matching review held on').fill(day(2));
  await page.getByLabel('Diligent relative search', { exact: true }).check();
  await page.getByLabel('Adoptive family', { exact: true }).selectOption({ label: 'SYN Foster Home Cedar' });
  await page.getByLabel('Home study approved on').fill(day(2));
  await page.getByLabel('Family selected on').fill(day(1));
  await page.getByRole('button', { name: 'Save search and matching' }).click();
  await expect(page.getByText('Search and matching saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm the adoptive family' }).click();
  await expect(page.getByText('Adoptive family selected.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm the pre-adoptive placement' })).toBeDisabled();
  await shot(page, 'adoption-01-matched');
}

/** placement plan: written, signed and completed (increment 28). */
export async function completePlacementPlan(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await expect(page.getByText(/Out-of-home placement plan due/).first()).toBeVisible();
  // Increment 228: the placement plans are on the Placement sub-tab.
  await removalTab(page, caseUrl, 'Placement');
  await page.getByRole('button', { name: 'Start the placement plan' }).click();
  await expect(page.getByText('Placement plan started.')).toBeVisible();
  for (const [label, text] of [
    [/The foster home or facility/, 'SYN: relative home close to the parents.'],
    [/Why the child is in placement/, 'SYN: the child was left alone.'],
    [/Services to the parents/, 'SYN: parenting classes.'],
    [/Services to meet the child/, 'SYN: counselling.'],
    [/Visits with parents/, 'SYN: weekly visits.'],
    [/Education and school stability/, 'SYN: same school.'],
    [/Health care, including mental health/, 'SYN: annual physical.'],
  ] as const)
    await page.getByLabel(label).fill(text);
  await page.getByRole('button', { name: 'Save the plan' }).click();
  await expect(page.getByText('Placement plan saved.')).toBeVisible();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const signatures = page.getByRole('group', { name: 'Signatures' });
  await signatures.getByRole('group', { name: 'Signature 1' }).getByLabel('Name').fill(`Sasha ${family}`);
  await signatures.getByRole('group', { name: 'Signature 1' }).getByLabel('Signed on').fill(day);
  await signatures.getByRole('group', { name: 'Signature 2' }).getByLabel('Name').fill('SYN Case Worker');
  await signatures.getByRole('group', { name: 'Signature 2' }).getByLabel('Signed on').fill(day);
  await page.getByRole('button', { name: 'Save the signatures' }).click();
  await expect(page.getByText('Signatures saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Complete the plan' }).click();
  await expect(page.getByText('Placement plan completed.')).toBeVisible();
  await shot(page, 'placement-plan-01-completed');
}

/**
 * Subsidy payments (increments 273, 285; ADR-014): the case lists the subsidy Payments tab with the
 * Guardianship and Adoption tabs, and no retired Assistance tab. The guardianship and adoption
 * agreements themselves are walked end to end in the guardianship and adoption live walks.
 */
export async function subsidyPaymentsTab(browser: Browser, w: RemovalWalk): Promise<void> {
  const { caseUrl } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await expect(page.getByRole('tab', { name: 'Assistance', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Payments', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Payment history' })).toBeVisible();
  await expect(page.getByText('No subsidy payments for this case yet.')).toBeVisible();
  await shot(page, 'subsidy-01-payments-tab');
}

/** provider expenses: a clothing allowance goes through the supervisor, finance review and fiscal supervisor (increment 47). */
export async function providerExpense(browser: Browser, w: RemovalWalk): Promise<void> {
  const { caseUrl, caseNumber } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Provider expenses' }).click();
  const form = page.getByRole('group', { name: 'Request a provider expense' });
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  await form.getByLabel('Placement').selectOption({ index: 1 });
  await form.getByLabel('Payment type').selectOption('clothing');
  await form.getByLabel('From').fill(day);
  await form.getByLabel('To').fill(day);
  await form.getByLabel('Cost cap (dollars)').fill('150');
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Provider expense sent for approval.')).toBeVisible();
  await approveOne(
    await signIn(browser, 'syn.supervisor'),
    'Ancillary payment \\(case supervisor\\)',
    caseNumber,
  );
  // Q47-2 (increment 58): the finance worker opens the case's finance records from the item.
  const fin = await signIn(browser, 'syn.finworker');
  await fin.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await fin.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  await fin.getByRole('link', { name: `Ancillary payment (finance review) · ${caseNumber}` }).click();
  await expect(fin.getByRole('heading', { name: `Case ${caseNumber}: finance records` })).toBeVisible();
  await expect(fin.getByText('Finance review: waiting')).toBeVisible();
  await shot(fin, 'expenses-00-finance-view');
  await approveOne(fin, 'Ancillary payment \\(finance review\\)', caseNumber);
  await approveOne(
    await signIn(browser, 'syn.fiscalsup'),
    'Ancillary payment \\(fiscal supervisor\\)',
    caseNumber,
  );
  await page.reload();
  await page.getByRole('tab', { name: 'Provider expenses' }).click();
  await expect(page.getByText('Fiscal supervisor: approved').first()).toBeVisible();
  await shot(page, 'expenses-01-approved');
}

/** ICPC: a request to place the child with a relative in Wisconsin is sent, approved and closed (increment 49). */
export async function icpcOutgoing(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl, caseNumber } = w;
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Interstate (ICPC)' }).click();
  const draft = page.getByRole('group', { name: 'New interstate placement request' });
  await draft.getByRole('checkbox', { name: `Rowan ${family}` }).check();
  await draft.getByLabel('Receiving state').selectOption('WI');
  await draft.getByLabel('Placement type').selectOption('relative');
  await page.getByRole('button', { name: 'Draft the request' }).click();
  await expect(page.getByText('ICPC request drafted.')).toBeVisible();
  const details = page.getByRole('group', { name: 'Receiving state and placement resource' });
  await details.getByLabel('Resource name').fill('SYN Aunt Juniper');
  await details.getByLabel('Resource address').fill('SYN 1 Lake Rd, Madison WI');
  await page.getByRole('button', { name: 'Save the details' }).click();
  await expect(page.getByText('Request details saved.')).toBeVisible();
  for (const doc of [
    'ICPC-100A request form',
    'Court order giving the agency jurisdiction',
    "The child's social and case history",
    'Current case plan',
    'Financial and medical plan',
  ]) {
    await page.getByRole('checkbox', { name: doc }).check();
    await expect(page.getByRole('checkbox', { name: doc })).toBeChecked();
  }
  await page.getByRole('button', { name: 'Send to the compact administrator' }).click();
  await expect(page.getByText('Request sent to the compact administrator.')).toBeVisible();
  const number = (await page
    .getByRole('heading', { name: /^ICPC-\d{2}-\d{5}/ })
    .first()
    .textContent())!.match(/ICPC-\d{2}-\d{5}/)![0];
  const state = await signIn(browser, 'syn.state');
  await approveOne(state, `ICPC request ${number}`, caseNumber);
  await state.goto('/app/icpc');
  const request = state
    .locator('section')
    .filter({ has: state.getByRole('heading', { name: new RegExp(number) }) });
  const decision = request.getByRole('group', { name: "Receiving state's decision" });
  await decision.getByLabel('Decision', { exact: true }).selectOption('approved');
  await decision
    .getByLabel('Decision date')
    .fill(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()));
  await decision.getByLabel('Note').fill('SYN: Wisconsin approved the placement.');
  await request.getByRole('button', { name: 'Record the decision' }).click();
  await expect(state.getByText("Receiving state's decision recorded.")).toBeVisible();
  await shot(state, 'icpc-01-approved');
  await page.reload();
  await page.getByRole('tab', { name: 'Interstate (ICPC)' }).click();
  await expect(page.getByText('Placement approved').first()).toBeVisible();
  await page
    .getByRole('group', { name: 'Close the request' })
    .getByLabel('Reason')
    .fill('SYN: the child moved to Wisconsin; supervision handed over.');
  // Increment 180 (Form 100B): closing an approved placement records why supervision ended.
  await page
    .getByRole('group', { name: 'Close the request' })
    .getByLabel('Why supervision ended (ICPC-100B)')
    .selectOption('other');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText('Request closed.')).toBeVisible();
}

/** ICPC incoming: Wisconsin asks to place a child here; home study, decision, supervision (increment 50). */
export async function icpcIncoming(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family } = w;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const state = await signIn(browser, 'syn.state');
  await state.goto('/app/icpc');
  const reg = state.getByRole('group', { name: 'Register an incoming request' });
  await reg.getByLabel('Sending state', { exact: true }).selectOption('WI');
  await reg.getByLabel("Sending state's reference").fill(`SYN-WI-${family}`);
  await reg.getByLabel('Received on').fill(day);
  await reg.getByLabel('Placement type').selectOption('relative');
  await reg.getByLabel('Placement resource').fill('SYN Uncle Basil');
  await reg.getByLabel('Given name').fill('Ash');
  await reg.getByLabel('Family name').fill(family);
  await state.getByRole('button', { name: 'Register' }).click();
  await expect(state.getByText('Incoming request registered.')).toBeVisible();
  const article = (page: typeof state) =>
    page.locator('article').filter({ has: page.getByRole('heading', { name: new RegExp(`Ash ${family}`) }) });
  await article(state).getByLabel('Local worker').selectOption({ label: 'SYN Case Worker' });
  await article(state).getByRole('button', { name: 'Assign' }).click();
  await expect(state.getByText('Worker assigned; the home study timeline has started.')).toBeVisible();

  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto('/app/icpc');
  const study = article(worker).getByRole('group', { name: 'Record the home study' });
  await study.getByLabel('Completed on').fill(day);
  await study.getByLabel('Recommendation').selectOption('approve');
  await study.getByLabel('Findings').fill('SYN: the home is safe and the uncle is ready.');
  await article(worker).getByRole('button', { name: 'Record the home study' }).click();
  await expect(worker.getByText('Home study recorded.')).toBeVisible();

  await state.reload();
  const decision = article(state).getByRole('group', { name: 'Decision to send back' });
  await decision.getByLabel('Decision', { exact: true }).selectOption('approve');
  await decision.getByLabel('Decision date').fill(day);
  await decision.getByLabel('Note').fill('SYN: approved for placement.');
  // Q50-1 (increment 62): approval opens a courtesy supervision case with a chosen supervisor.
  await decision
    .getByLabel('Supervisor of the courtesy supervision case')
    .selectOption({ label: 'SYN Case Supervisor' });
  await article(state).getByRole('button', { name: 'Record and send the decision' }).click();
  await expect(state.getByText('Decision recorded and sent back.')).toBeVisible();
  await expect(
    article(state)
      .getByRole('definition')
      .filter({ hasText: /SVC-\d{2}-\d{5}/ }),
  ).toBeVisible();

  await worker.reload();
  // The worker's copy links to the courtesy supervision case.
  await expect(article(worker).getByRole('link', { name: /SVC-\d{2}-\d{5}/ })).toBeVisible();
  const report = article(worker).getByRole('group', { name: 'Supervision report' });
  await report.getByLabel('Date').fill(day);
  await report.getByLabel('Report').fill('SYN: first visit; the child is settling in well.');
  await article(worker).getByRole('button', { name: 'Record the report' }).click();
  await expect(worker.getByText('Supervision report recorded.')).toBeVisible();
  await shot(worker, 'icpc-02-incoming-supervision');
  await article(worker).getByLabel('Reason').fill('SYN: Wisconsin closed its case.');
  await article(worker).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(worker.getByText('Incoming request closed.')).toBeVisible();
}

/** credit checks: the batch administrator looks for eligible youth; the case shows the tab (increment 51). */
export async function creditChecks(browser: Browser, w: RemovalWalk): Promise<void> {
  const { caseUrl } = w;
  // The walk's child is 7, so no check is created for them; the API test covers a 15-year-old.
  const state = await signIn(browser, 'syn.state');
  await goByMainNav(state, 'Credit checks');
  await expect(state.getByRole('heading', { name: 'Youth credit checks' })).toBeVisible();
  await state.getByRole('button', { name: 'Find eligible youth' }).click();
  await expect(state.getByText(/youth found eligible/)).toBeVisible();
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(caseUrl);
  await worker.getByRole('tab', { name: 'Credit checks' }).click();
  await expect(worker.getByText(/Checks are created for youth from age 14 in care/)).toBeVisible();
}

/** removal 5: a runaway is reported and ends before exit from care. */
export async function runawayArrangement(browser: Browser, w: RemovalWalk): Promise<void> {
  const { family, caseUrl, caseNumber } = w;
  const child = `Rowan ${family}`;
  const page = await signIn(browser, 'syn.caseworker');
  await removalTab(page, caseUrl, 'Placement');
  // Increment 176: the CJAMS living arrangement, sent to the supervisor (FD 15 ¶220-238).
  const away = page.getByRole('group', { name: 'Create a living arrangement' });
  await away.getByLabel(/^Child/).selectOption({ label: child });
  // Increment 229 (spec part B, B7): "Type", and Start Date and Start Time as two fields.
  await away.getByLabel(/^Type/).selectOption('runaway');
  const startAt = localInput(1);
  await away.getByLabel(/^Start Date/).fill(startAt.slice(0, 10));
  await away.getByLabel(/^Start Time/).fill(startAt.slice(11, 16));
  await away
    .getByRole('group', { name: /luggage at the time of their living arrangement/ })
    .getByLabel('No')
    .check();
  await away.getByRole('button', { name: 'Send the living arrangement for approval' }).click();
  await expect(page.getByText(/^Living arrangement sent for approval\./).first()).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, 'Living arrangement', caseNumber);
  await caseTab(page, caseUrl, 'Overview');
  await expect(page.getByText(/Report the missing child/).first()).toBeVisible();
  await removalTab(page, caseUrl, 'Placement');
  const report = page.getByRole('group', { name: 'Missing-child report' });
  await report.getByLabel(/Report reference/).fill('SYN-LE-0001');
  await report.getByRole('button', { name: 'Record the report' }).click();
  await expect(page.getByText('Missing-child report recorded.')).toBeVisible();
  const end = page.getByRole('group', { name: 'End: Runaway or missing' });
  await end.getByLabel('Note').fill('SYN: found safe at a friend’s home.');
  await end.getByRole('button', { name: 'End the living arrangement' }).click();
  await expect(page.getByText('Living arrangement ended.')).toBeVisible();
  await shot(page, 'removal-04-runaway');
}
