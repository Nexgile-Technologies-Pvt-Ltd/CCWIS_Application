import { defineConfig, devices } from '@playwright/test';

// Accessibility gate (engineering-standard §5.5, §8): axe-core against the production build.
// CI runs in the Playwright image (bundled Chromium); locally set PW_CHANNEL=chrome or msedge.
const port = Number(process.env['A11Y_PORT'] ?? 5200);
// Missouri RFP (2026-11-10): A11Y_THEME runs every spec with that theme already picked (e.g. missouri).
const theme = process.env['A11Y_THEME'];
const storageState = theme
  ? {
      cookies: [],
      origins: [
        { origin: `http://127.0.0.1:${port}`, localStorage: [{ name: 'ccwis.theme', value: theme }] },
      ],
    }
  : undefined;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  reporter: process.env['CI'] ? [['junit', { outputFile: 'test-results/a11y-junit.xml' }], ['list']] : 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, channel: process.env['PW_CHANNEL'], storageState },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env['PW_CHANNEL'] } },
    // Increment 199 (product owner's rules §6: desktop and tablet): a landscape and a portrait tablet.
    {
      name: 'tablet-1024',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1024, height: 768 },
        channel: process.env['PW_CHANNEL'],
      },
    },
    {
      name: 'tablet-768',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 768, height: 1024 },
        channel: process.env['PW_CHANNEL'],
      },
    },
    {
      name: 'mobile-390',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        channel: process.env['PW_CHANNEL'],
      },
    },
  ],
  webServer: {
    command: `node ../../tools/serve-static.mjs dist-e2e/browser ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env['CI'],
  },
});
