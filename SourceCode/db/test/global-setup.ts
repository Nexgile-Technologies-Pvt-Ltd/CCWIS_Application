import { runMigrations } from '../src/migrate.js';

/** Applies migrations once before all integration test files (they run in parallel). */
export default async function setup(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (url) await runMigrations(url);
}
