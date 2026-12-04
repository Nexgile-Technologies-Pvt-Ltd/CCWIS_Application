import { defineConfig } from 'drizzle-kit';

// Migrations are generated from the schema, then reviewed and committed (engineering-standard §6.3).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  schemaFilter: [
    'platform',
    'authz',
    'config',
    'audit',
    'documents',
    'person',
    'intake',
    'investigation',
    'workflow',
    'forms',
    'casework',
    'provider',
    'court',
    'eligibility',
    'finance',
    'icwa',
    'mobile',
  ],
  dbCredentials: { url: process.env['DATABASE_URL'] ?? '' },
});
