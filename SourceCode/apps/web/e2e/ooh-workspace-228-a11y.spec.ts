import { expect, type Page, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PROVIDERS, SERVICE_CASE_IN_CARE } from './fixtures-removal';
import {
  CHILD_TWO,
  DRAFT_BLOCKED_ID,
  DRAFT_READY_ID,
  OOH_228_CASE,
  OOH_228_DRAFTS,
  OOH_228_OPEN,
  PLACEMENT_REMINDERS,
  PROVIDER_DETAILS,
  REMOVAL_MANNERS,
} from './fixtures-ooh-228';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 228 (OOH-D-9, 13, 21, 23, 25, 32, 33; spec part B, B4 and B6): the removal and placement
 * workspace. The Child Removal and Placement tabs; child cards (check box, Person ID, date of birth,
 * removal date or "Not Removed", the safety assessment recommendation, placement status, Payment
 * History and History); several siblings ticked for one removal each with Judicial determination
 * pre-selected; the blocking Removal Start Date Checklist pop-up; + Add and its chooser; the read-only
 * provider block, rate category and Back to search results; the per-child grid with its approval
 * trail; the next-steps dialog. Zero WCAG 2.2 AA violations on every project (desktop, 1024, 768
 * and 390 px). Synthetic data only.
 */
test.describe.configure({ timeout: 90_000 });

const TRAIL = [
  {
    id: 'SYN-TRAIL-228',
    kind: 'casework.placement',
    title: 'Placement · SVC-26-00003',
    status: 'approved',
    requestedAt: '2026-11-01T14:00:00Z',
    requestedByName: 'SYN Case Worker',
    assignedToName: 'SYN Case Supervisor',
    decidedAt: '2026-11-01T16:00:00Z',
    decidedByName: 'SYN Case Supervisor',
    justification: 'SYN: a relative close to the school.',
    note: null,
  },
];

/** The common mocks, then this spec's case and command routes (registered later, so they win). */
async function setUp(page: Page, caseId: string, view: unknown): Promise<{ posts: string[] }> {
  const posts: string[] = [];
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${caseId}`, (route) => route.fulfill({ json: view }));
  await page.route('**/api/v1/config/code-tables/removal-manner/values', (route) =>
    route.fulfill({ json: REMOVAL_MANNERS }),
  );
  await page.route('**/api/v1/config/code-tables/placement-reminder/values', (route) =>
    route.fulfill({ json: PLACEMENT_REMINDERS }),
  );
  await page.route('**/api/v1/approvals/subjects/**', (route) => route.fulfill({ json: TRAIL }));
  await page.route('**/api/v1/casework/removals/*/provider-search/*', (route) =>
    route.fulfill({ json: PROVIDER_DETAILS }),
  );
  // Increment 243: the search list (one placeable provider), for Select and Next.
  await page.route('**/api/v1/casework/removals/*/provider-search?**', (route) =>
    route.fulfill({
      json: [
        {
          ...PROVIDER_DETAILS,
          type: 'foster-home',
          county: 'Demo County',
          available: 1,
          eligible: true,
          selectable: true,
          conditions: [],
        },
      ],
    }),
  );
  await page.route('**/api/v1/casework/removals/*/transitions/submit', async (route) => {
    posts.push(new URL(route.request().url()).pathname);
    await route.fulfill({ status: 201, json: { id: 'ok' } });
  });
  await page.route('**/api/v1/casework/removals/*/placements', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts.push(new URL(route.request().url()).pathname);
    await route.fulfill({ status: 201, json: { id: 'syn-new-placement' } });
  });
  return { posts };
}

const openTab = async (page: Page, caseId: string, sub: 'Child Removal' | 'Placement') => {
  await page.goto(`/app/casework/cases/${caseId}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  const tabs = page.getByRole('tablist', { name: 'Removal and placement' });
  await tabs.getByRole('tab', { name: sub }).click();
  return tabs;
};

test('child removal: two tabs, child cards, several siblings and Judicial determination pre-selected', async ({
  page,
}) => {
  await setUp(page, SERVICE_CASE_OPEN.id, OOH_228_OPEN);
  const tabs = await openTab(page, SERVICE_CASE_OPEN.id, 'Child Removal');
  // WAI-ARIA tabs: arrow keys move between Child Removal and Placement.
  await expect(tabs.getByRole('tab', { name: 'Child Removal' })).toHaveAttribute('aria-selected', 'true');
  await tabs.getByRole('tab', { name: 'Child Removal' }).press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Placement' })).toBeFocused();
  await expect(tabs.getByRole('tab', { name: 'Placement' })).toHaveAttribute('aria-selected', 'true');
  await tabs.getByRole('tab', { name: 'Placement' }).press('Home');
  await expect(tabs.getByRole('tab', { name: 'Child Removal' })).toHaveAttribute('aria-selected', 'true');

  const cards = page.getByRole('group', { name: /tick the children to remove/ });
  const avery = cards.getByRole('listitem').filter({ hasText: 'Avery Testcase' });
  await expect(avery.getByText('Not Removed')).toBeVisible();
  await expect(avery.getByText('Safety assessment recommendation: Unsafe')).toBeVisible();
  await expect(avery.getByText('Person ID')).toBeVisible();
  await expect(avery.getByText('No placement')).toBeVisible();
  await expect(avery.getByRole('link', { name: 'Payment History of Avery Testcase' })).toHaveAttribute(
    'href',
    /\/app\/finance\/clients\//,
  );

  const form = page.getByRole('group', { name: 'Record a removal' });
  await expect(form.getByText(/Tick one or more children/)).toBeVisible();
  await cards.getByRole('checkbox', { name: 'Avery Testcase' }).check();
  await cards.getByRole('checkbox', { name: 'Riley Testcase' }).check();
  await expect(form.getByText('Avery Testcase and Riley Testcase')).toBeVisible();
  await expect(form.getByText(/one removal record per child/)).toBeVisible();
  const type = form.getByRole('group', { name: /^Removal type/i });
  await expect(type.getByLabel('Judicial determination')).toBeChecked();
  await expect(type.getByLabel('Safe haven')).not.toBeChecked();
  // Increment 242 (B4): the buttons stay enabled; a missing field shows "Please fill required field".
  await expect(page.getByRole('button', { name: 'Save as draft' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeEnabled();
  await expectAccessible(page);

  // History opens the removal history pop-up (increment 213's dialog).
  await avery.getByRole('button', { name: 'History of Avery Testcase' }).click();
  const pop = page.getByRole('dialog', { name: /Removal history/ });
  await expect(pop).toBeVisible();
  await expectAccessible(page);
  await pop.getByRole('button', { name: 'Close' }).click();
  await expect(avery.getByRole('button', { name: 'History of Avery Testcase' })).toBeFocused();
});

test('send for approval: the blocking Removal Start Date Checklist pop-up, then the B4 message', async ({
  page,
}) => {
  const { posts } = await setUp(page, SERVICE_CASE_OPEN.id, OOH_228_DRAFTS);
  await openTab(page, SERVICE_CASE_OPEN.id, 'Child Removal');
  const blocked = page.getByRole('article', { name: /Avery Testcase · removal/ });
  const opener = blocked.getByRole('button', { name: 'Send for approval' });
  await opener.click();
  const pop = page.getByRole('dialog', { name: 'Removal Start Date Checklist' });
  await expect(pop).toBeVisible();
  const items = pop.getByRole('listitem');
  await expect(items).toHaveText([
    /Not done: child has an active legal custody record\s*Record legal custody in Court/,
    /Done: child is not over the age of 18/,
    /Done: Primary citizenship required/,
    /Done: birth date on or before removal date/,
  ]);
  await expect(pop.getByText(/All unchecked items must be completed/)).toBeVisible();
  await expectAccessible(page);
  await pop.getByRole('button', { name: 'OK' }).click();
  await expect(pop).toBeHidden();
  await expect(opener).toBeFocused();
  expect(posts).toEqual([]);

  const ready = page.getByRole('article', { name: /Riley Testcase · removal/ });
  await ready.getByRole('button', { name: 'Send for approval' }).click();
  await expect(pop.getByText(/Every item is complete/)).toBeVisible();
  await expect(pop.getByRole('listitem').first()).toContainText(
    'Done: child has an active legal custody record',
  );
  await pop.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByText('Child Removal Information sent to supervisor for approval')).toBeVisible();
  expect(posts).toEqual([`/api/v1/casework/removals/${DRAFT_READY_ID}/transitions/submit`]);
  expect(posts).not.toContain(`/api/v1/casework/removals/${DRAFT_BLOCKED_ID}/transitions/submit`);
});

test('placement tab: cards, the per-child grid with its approval trail, and the + Add chooser', async ({
  page,
}) => {
  await setUp(page, SERVICE_CASE_IN_CARE.id, OOH_228_CASE);
  await openTab(page, SERVICE_CASE_IN_CARE.id, 'Placement');
  const cards = page.getByRole('group', { name: /tick the children, then Add/ });
  const avery = cards.getByRole('listitem').filter({ hasText: 'Avery Testcase' });
  await expect(avery.getByText('Approved · SYN Kinship Home Aspen')).toBeVisible();
  await expect(avery.getByText('Safety assessment recommendation: Unsafe')).toBeVisible();
  await expect(
    cards.getByRole('listitem').filter({ hasText: 'Riley Testcase' }).getByText('Not Removed'),
  ).toBeVisible();

  // OOH-D-33: TYPE / NAME / ADDRESS / START DATE / END DATE / STATUS / ACTION per child.
  const grid = page.getByRole('table', { name: 'Placements and living arrangements of Avery Testcase' });
  await expect(grid.getByRole('columnheader')).toHaveText([
    'Type',
    'Name',
    'Address',
    'Start date',
    'End date',
    'Status',
    'Action',
  ]);
  const row = grid.getByRole('row').filter({ hasText: '7 SYN Lane, Demo City' });
  await expect(
    row.getByRole('cell', { name: 'Placement · Relative Foster Care', exact: true }),
  ).toBeVisible();
  await expect(grid.getByRole('cell', { name: /Child moved to another placement/ })).toBeVisible();
  await expect(
    page
      .getByRole('table', { name: 'Placements and living arrangements of Riley Testcase' })
      .getByText('No placement or living arrangement yet.'),
  ).toBeVisible();
  const view = row.getByRole('button', { name: /Placement · Relative Foster Care/ });
  await expect(view).toContainText('View');
  await view.click();
  await expect(view).toHaveAttribute('aria-expanded', 'true');
  const details = page.getByRole('region', { name: /^Details: Placement · Relative Foster Care/ });
  await expect(details.getByText('Exit this placement')).toBeVisible();
  await expect(details.getByRole('cell', { name: 'SYN: a relative close to the school.' })).toBeVisible();
  await expectAccessible(page);

  // + Add waits for a ticked child; a placement needs an approved removal.
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await expect(add).toBeDisabled();
  await cards.getByRole('checkbox', { name: 'Riley Testcase' }).check();
  await add.click();
  const chooser = page.getByRole('dialog', { name: 'Add for Riley Testcase' });
  await expect(chooser.getByLabel('Create a Placement for the child/children')).toBeDisabled();
  await expect(chooser.getByText('A placement needs an approved removal.', { exact: false })).toBeVisible();
  await expect(chooser.getByLabel('Create a Living Arrangement for the child/children')).toBeChecked();
  await expectAccessible(page);
  await chooser.getByRole('button', { name: 'Continue' }).click();
  // The living arrangement form starts with the chosen child (229's startFor input).
  const child = page.getByRole('group', { name: 'Create a living arrangement' }).getByLabel(/^Child/);
  await expect(child).toHaveValue(CHILD_TWO.id);
  await expect(child).toBeFocused();
});

test('create a placement: provider block, rate category, Back to search results and the next steps', async ({
  page,
}) => {
  const { posts } = await setUp(page, SERVICE_CASE_IN_CARE.id, OOH_228_CASE);
  await openTab(page, SERVICE_CASE_IN_CARE.id, 'Placement');
  await page
    .getByRole('group', { name: /tick the children, then Add/ })
    .getByRole('checkbox', { name: 'Avery Testcase' })
    .check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Add for Avery Testcase' });
  await chooser.getByLabel('Create a Placement for the child/children').check();
  await chooser.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('region', { name: 'New placement' })).toBeFocused();

  // Increment 243 (B6): the provider comes from Search Provider, a selected row and Next.
  const pickProvider = async () => {
    await page.getByLabel('Public', { exact: true }).check();
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('radio', { name: `Select ${PROVIDERS[1]!.name}` }).check();
    await page.getByRole('button', { name: 'Next' }).click();
  };
  await pickProvider();
  const form = page.getByRole('group', { name: 'Create a placement for Avery Testcase' });
  const block = form.getByRole('region', { name: 'Placement details' });
  for (const text of [
    'SYN-PRV-002',
    'SYN Family Services',
    '3 SYN Avenue, Demo City',
    'SYN Licensing Worker',
    '555-0100',
  ])
    await expect(block.getByText(text, { exact: true })).toBeVisible();
  await form.getByLabel(/^Placement structure/).selectOption('regular-foster-care');
  await expect(form.getByText('Basic board rate (paid per day)')).toBeVisible();
  await expect(form.getByLabel(/^Begin date/)).toBeVisible();
  await expect(form.getByLabel(/^Begin time/)).toBeVisible();
  await expectAccessible(page);

  await form.getByRole('button', { name: 'Back to search results' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('radio', { name: `Select ${PROVIDERS[1]!.name}` })).toBeVisible();

  await page.getByRole('radio', { name: `Select ${PROVIDERS[1]!.name}` }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await form.getByLabel(/^Placement structure/).selectOption('regular-foster-care');
  await form
    .getByRole('group', { name: /^Response accepted/ })
    .getByLabel('Yes')
    .check();
  await form.getByLabel(/^Relationship to child/).selectOption('non-relative');
  await form.getByLabel(/least restrictive placement/).fill('SYN: the closest licensed home to school.');
  await form
    .getByRole('group', { name: /luggage at the time of their placement/ })
    .getByLabel('No')
    .check();
  await form.getByRole('button', { name: 'Send for approval' }).click();

  const done = page.getByRole('dialog', { name: 'Placement added successfully' });
  await expect(done.getByText('Sent to the supervisor for approval for Avery Testcase.')).toBeVisible();
  await expect(done.getByRole('listitem')).toHaveText(PLACEMENT_REMINDERS.map((r) => r.label));
  await expectAccessible(page);
  await done.getByRole('button', { name: 'OK' }).click();
  await expect(done).toBeHidden();
  expect(posts).toEqual([`/api/v1/casework/removals/${SERVICE_CASE_IN_CARE.removals[0]!.id}/placements`]);
});
