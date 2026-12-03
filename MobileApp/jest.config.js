const path = require('path');

const shared = {
  '^@ccwis/contracts$': '<rootDir>/../SourceCode/packages/contracts/src/index.ts',
  '^@ccwis/engine-rules$': '<rootDir>/../SourceCode/packages/engine-rules/src/index.ts',
  '^@ccwis/engine-forms$': '<rootDir>/../SourceCode/packages/engine-forms/src/index.ts',
  '^@/(.*)$': '<rootDir>/src/$1',
};

/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      // Domain rules, database, sync engine, transport and the fake server: plain Node.
      displayName: 'core',
      testEnvironment: 'node',
      rootDir: __dirname,
      testMatch: ['<rootDir>/src/core/**/*.test.ts', '<rootDir>/fake-server/**/*.test.ts', '<rootDir>/src/services/**/*.test.ts', '<rootDir>/src/features/**/*.test.ts', '<rootDir>/test/**/*.test.ts'],
      transform: { '\\.[jt]sx?$': ['babel-jest', { configFile: path.join(__dirname, 'babel.config.js') }] },
      transformIgnorePatterns: ['/node_modules/(?!(@noble)/)'],
      moduleNameMapper: shared,
      resolver: '<rootDir>/jest.resolver.js',
    },
    {
      // Screens with React Native Testing Library.
      displayName: 'ui',
      preset: 'jest-expo',
      rootDir: __dirname,
      testMatch: ['<rootDir>/src/ui/**/*.test.tsx', '<rootDir>/src/app/**/*.test.tsx', '<rootDir>/src/features/**/*.test.tsx', '<rootDir>/test/**/*.test.tsx'],
      moduleNameMapper: shared,
      resolver: '<rootDir>/jest.resolver.js',
      setupFiles: ['<rootDir>/test/setup.ts'],
      transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|standard-navigation|@noble)',
      ],
    },
  ],
};
