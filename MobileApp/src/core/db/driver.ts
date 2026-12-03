/**
 * The database the repositories use. On the device the driver is expo-sqlite with SQLCipher
 * (src/platform/database.ts); in tests it is sql.js, the same SQL compiled to WebAssembly
 * (Project Documentation §17). Every statement goes through one queue, so a transaction never
 * interleaves with other statements (expo-sqlite's withTransactionAsync caveat, Docs).
 */
export type SqlValue = string | number | null | Uint8Array;
export type SqlParams = readonly SqlValue[];

/** What a platform driver provides: raw statements on one connection. */
export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params: SqlParams): Promise<{ changes: number; lastInsertRowId: number }>;
  all<T>(sql: string, params: SqlParams): Promise<T[]>;
  close(): Promise<void>;
}

/** What repositories use: statements and transactions. */
export interface Sql {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlParams): Promise<{ changes: number; lastInsertRowId: number }>;
  all<T>(sql: string, params?: SqlParams): Promise<T[]>;
  get<T>(sql: string, params?: SqlParams): Promise<T | undefined>;
}

export interface Database extends Sql {
  /** Runs `fn` in one transaction; a throw rolls everything back (MOB-VIS-03, MOB-SYNC-04). */
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
  /** Tables changed since the last notification; screens re-read on change. */
  onChange(listener: (tables: ReadonlySet<string>) => void): () => void;
  /** Marks tables changed (called by repositories after writes). */
  touch(...tables: string[]): void;
  close(): Promise<void>;
}

export function createDatabase(driver: SqlDriver): Database {
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(tables: ReadonlySet<string>) => void>();
  let pending = new Set<string>();
  let scheduled = false;

  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  const direct: Sql = {
    exec: (sql) => driver.exec(sql),
    run: (sql, params = []) => driver.run(sql, params),
    all: <T>(sql: string, params: SqlParams = []) => driver.all<T>(sql, params),
    get: async <T>(sql: string, params: SqlParams = []) => (await driver.all<T>(sql, params))[0],
  };

  const flush = () => {
    scheduled = false;
    const tables = pending;
    pending = new Set();
    for (const l of listeners) l(tables);
  };

  return {
    exec: (sql) => serial(() => direct.exec(sql)),
    run: (sql, params) => serial(() => direct.run(sql, params)),
    all: <T>(sql: string, params?: SqlParams) => serial(() => direct.all<T>(sql, params)),
    get: <T>(sql: string, params?: SqlParams) => serial(() => direct.get<T>(sql, params)),
    transaction: <T>(fn: (tx: Sql) => Promise<T>) =>
      serial(async () => {
        await driver.exec('BEGIN IMMEDIATE');
        try {
          const out = await fn(direct);
          await driver.exec('COMMIT');
          return out;
        } catch (e) {
          await driver.exec('ROLLBACK');
          throw e;
        }
      }),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    touch(...tables) {
      for (const t of tables) pending.add(t);
      if (!scheduled) {
        scheduled = true;
        // One notice for the touches of this turn. A microtask, not a timer: a timer can be lost
        // with a replaced clock (fake timers in tests), which would leave `scheduled` stuck.
        void Promise.resolve().then(flush);
      }
    },
    close: () => serial(() => driver.close()),
  };
}
