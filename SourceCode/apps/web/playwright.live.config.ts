import { defineConfig, devices } from '@playwright/test';

// Live end-to-end walk against the LOCAL stack (Keycloak, API, web dev server), signing in as the
// synthetic users from tools/seed-dev.mjs. Not part of CI. Run: pnpm --filter @ccwis/web run test:live
export default defineConfig({
  testDir: 'e2e-live',
  timeout: 120_000,
  // The local stack is shared (other walks, checkers and hot reloads): allow slow saves.
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env['LIVE_BASE_URL'] ?? 'http://localhost:4200',
    channel: process.env['PW_CHANNEL'],
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 1000 },
    // Increments 286-287: pages routed to LIVE_WEB_URL (e2e-live/live-session.ts) come from no
    // network address, so the browser's local-network checks would block the sign-in server.
    ...(process.env['LIVE_WEB_URL']
      ? {
          launchOptions: {
            args: [
              '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights',
            ],
          },
        }
      : {}),
  },
});
