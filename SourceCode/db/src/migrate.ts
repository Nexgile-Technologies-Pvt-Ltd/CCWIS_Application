import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/** Applies the reviewed SQL migrations in db/migrations. Connection string from DATABASE_URL only. */
export async function runMigrations(connectionString: string): Promise<void> {
  const pool = new pg.Pool({ connectionString });
  try {
    const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end();
  }
}

// Real paths: in a deployed image the package is reached through a pnpm symlink, so the plain path
// of the script and of this module differ (it then did nothing, silently).
const invoked = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invoked === realpathSync(fileURLToPath(import.meta.url))) {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');
  await runMigrations(url);
  process.stdout.write('migrations applied\n');
}
