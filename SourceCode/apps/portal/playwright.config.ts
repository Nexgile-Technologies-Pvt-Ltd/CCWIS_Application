import { defineConfig, devices } from '@playwright/test';

// Accessibility gate (engineering-standard §5.5, §8): axe-core against the production build.
// CI runs in the Playwright image (bundled Chromium); locally set PW_CHANNEL=chrome or msedge.
const port = Number(process.env['A11Y_PORT'] ?? 5300);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  reporter: process.env['CI'] ? [['junit', { outputFile: 'test-results/a11y-junit.xml' }], ['list']] : 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, channel: process.env['PW_CHANNEL'] },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env['PW_CHANNEL'] } },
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
    command: `node ../../tools/serve-static.mjs dist/browser ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env['CI'],
  },
});
