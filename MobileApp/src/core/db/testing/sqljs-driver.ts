import initSqlJs from 'sql.js';
import type { SqlDriver, SqlParams } from '../driver';

/** sql.js (SQLite in WebAssembly) so the app's SQL runs in tests on any computer (Project Documentation §5.3). */
export async function createSqlJsDriver(): Promise<SqlDriver & { raw: import('sql.js').Database }> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  return {
    raw: db,
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql: string, params: SqlParams) {
      db.run(sql, params as never);
      const changes = db.getRowsModified();
      const last = db.exec('SELECT last_insert_rowid() AS id')[0]?.values[0]?.[0];
      return { changes, lastInsertRowId: Number(last ?? 0) };
    },
    async all<T>(sql: string, params: SqlParams) {
      const stmt = db.prepare(sql);
      try {
        stmt.bind(params as never);
        const rows: T[] = [];
        while (stmt.step()) rows.push(stmt.getAsObject() as T);
        return rows;
      } finally {
        stmt.free();
      }
    },
    async close() {
      db.close();
    },
  };
}
