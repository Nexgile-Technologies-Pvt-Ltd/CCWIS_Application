import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Integration tests need PostgreSQL 16 (dev stack or CI service) at DATABASE_URL.
export default defineConfig({
  test: {
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: ['test/**/*.int.spec.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
