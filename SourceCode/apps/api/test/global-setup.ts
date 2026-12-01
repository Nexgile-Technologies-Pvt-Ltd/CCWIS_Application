import { runMigrations } from '@ccwis/db';

export default async function setup(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (url) await runMigrations(url);
}
