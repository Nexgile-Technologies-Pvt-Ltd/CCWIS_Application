// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // maestro/scripts run inside Maestro (its own JavaScript globals), not in the app.
    ignores: ['dist/*', 'coverage/*', 'fake-server/data/*', 'maestro/**', 'android/**', 'ios/**'],
  },
  {
    // zod schemas declare a value and a type with the same name, which TypeScript allows.
    rules: { '@typescript-eslint/no-redeclare': 'off' },
  },
]);
