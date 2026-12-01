import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';

/**
 * Increment 232: what every live walk of the out-of-home work shares: the sign-in of the synthetic
 * users (Keycloak, password from the git-ignored .env), screenshots, local dates, and the approval
 * queue. Synthetic data only.
 */
export const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
export const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';

/** Random letters per run, so earlier runs never look like duplicates of this one. */
export function randomFamily(): string {
  return Array.from({ length: 8 }, (_, i) =>
    String.fromCharCode((i === 0 ? 65 : 97) + Math.floor(Math.random() * 26)),
  ).join('');
}

/** Every signed-in context; the specs close them after each test so open pages do not pile up. */
const opened: BrowserContext[] = [];
export async function closeOpened(): Promise<void> {
  await Promise.all(opened.splice(0).map((c) => c.close()));
}

/**
 * Increments 286 and 287: a walk can run against a web build and an API on other ports than the
 * shared 4200/3000 while the browser still sees http://localhost:4200 (the only address the sign-in
 * client accepts): LIVE_WEB_URL serves the pages and LIVE_API_URL the /api calls, through the
 * browser context's routing. Unset, nothing changes.
 */
const WEB_URL = process.env['LIVE_WEB_URL'];
const API_URL = process.env['LIVE_API_URL'];
export async function routeToLocalServers(context: BrowserContext): Promise<void> {
  if (!WEB_URL && !API_URL) return;
  const origin = new URL(process.env['LIVE_BASE_URL'] ?? 'http://localhost:4200').origin;
  await context.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    const target = url.pathname.startsWith('/api/') ? (API_URL ?? origin) : (WEB_URL ?? origin);
    // A reused connection the server has just closed answers ECONNRESET: try again, as a browser would.
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await route.fetch({ url: `${target}${url.pathname}${url.search}` });
        await route.fulfill({ response });
        return;
      } catch (err) {
        if (attempt >= 3 || !/ECONNRESET|socket hang up|ECONNREFUSED/.test(String(err))) {
          await route.abort().catch(() => undefined);
          return;
        }
      }
    }
  });
}

export async function signIn(browser: Browser, username: string): Promise<Page> {
  const context = await browser.newContext();
  opened.push(context);
  await routeToLocalServers(context);
  const page = await context.newPage();
  await page.goto('/app/home');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#kc-login').click();
  await page.waitForURL(/localhost:4200\/app\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return page;
}

export const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

/** A `datetime-local` value `hours` before now, in the browser's time zone. */
export function localInput(hoursAgo: number): string {
  const d = new Date(Date.now() - hoursAgo * 3600_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** A day in the agency's time zone (Demo County, America/Chicago), `daysAgo` before today. */
export function agencyDay(daysAgo = 0): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date(Date.now() - daysAgo * 86_400_000),
  );
}

/**
 * A calendar day `days` from today, as yyyy-mm-dd, in the agency's time zone: the app's own dates are
 * agency days, so a walk run just after midnight on this machine must not enter tomorrow.
 */
export function isoDay(days: number): string {
  return agencyDay(-days);
}

/** Q8-5: outside Demo County office hours (Mon–Fri 08:00–16:59 Chicago) the director approves removals. */
export function officeHoursNow(): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(Date.now()));
  const day = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  return !['Sat', 'Sun'].includes(day) && hour >= 8 && hour <= 16;
}

/** The user who may approve a removal now (Q8-5). */
export const removalApprover = () => (officeHoursNow() ? 'syn.supervisor' : 'syn.director');

/**
 * Approves one item from the approval queue (increment 83: search first). Increment 249: the
 * decision dialog is "Please confirm decision : Approved" and its button is still Approve.
 * `title` is a regular expression source (escape parentheses).
 */
export async function approveOne(
  page: Page,
  title: string,
  search: string,
  /** The queue row's summary, when the walk checks it (labels, never code keys). */
  summary?: string,
): Promise<void> {
  await page.goto('/app/work/approvals');
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill(search);
  const button = page.getByRole('button', { name: new RegExp(`^Approve ${title} · ${search}$`) });
  await expect(button).toHaveCount(1);
  if (summary) await expect(page.getByRole('row').filter({ has: button })).toContainText(summary);
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Please confirm decision : Approved' });
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(button).toHaveCount(0);
}

/**
 * Increment 243 (OOH-31, B6): a placement (or its exit, change or void) is decided in the
 * "Placement review" dialog opened by the queue's Review button: Approve is pre-selected and the
 * Supervisor comment/reason is required, then Submit.
 */
export async function reviewPlacement(
  page: Page,
  title: string,
  caseNumber: string,
  /** One item per child placed together (Q-5). */
  count = 1,
): Promise<void> {
  await page.goto('/app/work/approvals');
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  const button = page.getByRole('button', { name: new RegExp(`^Review ${title} · ${caseNumber}$`) });
  await expect(button).toHaveCount(count);
  for (let left = count; left > 0; left--) {
    await button.first().click();
    const dialog = page.getByRole('dialog', { name: /^Placement review/ });
    await expect(dialog.getByRole('radio', { name: 'Approve' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Submit' }).click();
    // An empty comment is refused on the screen (B6) and nothing is sent.
    await expect(dialog.getByText('Please enter Supervisor Comment/Reason.')).toBeVisible();
    await dialog.getByLabel(/^Supervisor comment\/reason/).fill('SYN: the provider meets the child’s needs.');
    await dialog.getByRole('button', { name: 'Submit' }).click();
    await expect(dialog).toBeHidden();
    await expect(button).toHaveCount(left - 1);
  }
}

/** Opens a service case tab by its name (the case menu is WAI-ARIA tabs). */
export async function caseTab(page: Page, caseUrl: string, tab: string): Promise<void> {
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: tab, exact: true }).click();
}

/** Opens the Removal and placement tab, then its Child Removal or Placement sub-tab (increment 228). */
export async function removalTab(
  page: Page,
  caseUrl: string,
  sub: 'Child Removal' | 'Placement',
): Promise<void> {
  await caseTab(page, caseUrl, 'Removal and placement');
  await page
    .getByRole('tablist', { name: 'Removal and placement' })
    .getByRole('tab', { name: sub, exact: true })
    .click();
}
