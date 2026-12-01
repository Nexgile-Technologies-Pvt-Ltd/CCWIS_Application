import { defineConfig } from 'vitest/config';

// Unit tests for framework-free code (core services' pure logic, pipes); component and
// accessibility checks run in Playwright with axe-core against the built app (e2e/).
export default defineConfig({
  test: { include: ['src/**/*.spec.ts'], environment: 'node' },
});
