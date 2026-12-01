import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// API integration tests: real PostgreSQL 16 (DATABASE_URL), real RLS, real JWT verification.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/**/*.int.spec.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
