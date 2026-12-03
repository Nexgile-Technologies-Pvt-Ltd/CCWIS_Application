// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'coverage/*', 'fake-server/data/*'],
  },
  {
    // zod schemas declare a value and a type with the same name, which TypeScript allows.
    rules: { '@typescript-eslint/no-redeclare': 'off' },
  },
]);
