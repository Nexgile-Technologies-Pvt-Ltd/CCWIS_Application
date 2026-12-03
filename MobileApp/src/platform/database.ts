import * as SQLite from 'expo-sqlite';
import { createDatabase, type Database, type SqlDriver, type SqlParams } from '@/core/db/driver';
import { sqlcipherKeyPragma } from '@/core/security/keys';
import { migrate } from '@/core/db/schema';
import { allMigrations } from '@/features/registry';

/**
 * The encrypted local store (Spec, tech §4.3–§4.4; MOB-SEC-01): SQLCipher through expo-sqlite
 * (`useSQLCipher` in app.json). The app refuses to open a store without SQLCipher, because
 * `PRAGMA key` is silently ignored there and data would be stored in the clear (Docs: expo-sqlite,
 * "SQLCipher").
 */
export const DB_NAME = 'ccwis-field.db';

export class EncryptionUnavailableError extends Error {
  constructor() {
    super('This build does not include database encryption. Install the agency build of the app.');
    this.name = 'EncryptionUnavailableError';
  }
}

function driverFor(db: SQLite.SQLiteDatabase): SqlDriver {
  const p = (params: SqlParams) => params as SQLite.SQLiteBindValue[];
  return {
    exec: (sql) => db.execAsync(sql),
    async run(sql, params) {
      const r = await db.runAsync(sql, p(params));
      return { changes: r.changes, lastInsertRowId: r.lastInsertRowId };
    },
    all: <T>(sql: string, params: SqlParams) => db.getAllAsync<T>(sql, p(params)),
    close: () => db.closeAsync(),
  };
}

export async function openEncryptedDatabase(dataKey: Uint8Array): Promise<Database> {
  const raw = await SQLite.openDatabaseAsync(DB_NAME);
  const cipher = await raw.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  if (cipher == null) {
    await raw.closeAsync();
    throw new EncryptionUnavailableError();
  }
  await raw.execAsync(sqlcipherKeyPragma(dataKey));
  // A wrong key fails on the first read ("file is not a database").
  await raw.getFirstAsync('SELECT count(*) AS n FROM sqlite_master');
  await raw.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const db = createDatabase(driverFor(raw));
  await migrate(db, allMigrations());
  return db;
}

/** Deletes the database file (after the keys are destroyed, Spec, tech §4.4). */
export async function deleteDatabaseFile(): Promise<void> {
  await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => undefined);
}
