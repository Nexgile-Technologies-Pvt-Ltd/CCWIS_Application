import { createHash } from 'node:crypto';
import { auditEvent, rowChange } from '@ccwis/db';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

/**
 * Increment 136 (F3): tamper evidence. Each tenant's audit records (business events and row
 * changes, each table its own chain) are sealed in sequence order: a row's hash is the SHA-256 of
 * the previous row's hash and the row's own content. Changing, removing or reordering a sealed row
 * breaks every hash after it, which `verify` reports. The database refuses updates other than
 * sealing and refuses deletes (migration 0143), so the chain guards against changes made around the
 * application, for example directly in the database.
 */
export const GENESIS = '0'.repeat(64);

/** Stable JSON: object keys sorted at every level, so the same content always hashes the same. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([k]) => k !== 'hash' && k !== 'prevHash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/**
 * Columns added to audit.audit_event after rows were sealed (migration 0223, mobile sync: device,
 * command and capture time). A null value is left out of the hashed content, so a row sealed before
 * the columns existed hashes as it did then; a value, once written, is covered like any other column.
 */
const ADDED_COLUMNS = new Set(['deviceId', 'commandId', 'capturedAt']);

/** The content a row's hash covers. */
export function chainContent(row: unknown): unknown {
  if (row === null || typeof row !== 'object' || Array.isArray(row) || row instanceof Date) return row;
  return Object.fromEntries(
    Object.entries(row as Record<string, unknown>).filter(([k, v]) => !(v === null && ADDED_COLUMNS.has(k))),
  );
}

export const chainHash = (prev: string, row: unknown): string =>
  createHash('sha256')
    .update(prev)
    .update('\n')
    .update(canonical(chainContent(row)))
    .digest('hex');

const TABLES = { 'audit.audit_event': auditEvent, 'audit.row_change': rowChange } as const;
type ChainTable = keyof typeof TABLES;
const BATCH = 1000;

/** Seals the tenant's unsealed rows of one table, oldest first; returns how many. */
export async function seal(tx: Tx, name: ChainTable): Promise<number> {
  const table = TABLES[name];
  const [last] = await tx.db
    .select({ hash: table.hash })
    .from(table)
    .where(and(eq(table.agencyId, tx.actor.agencyId), isNotNull(table.hash)))
    .orderBy(sql`${table.seq} desc`)
    .limit(1);
  let prev = last?.hash ?? GENESIS;
  let sealed = 0;
  for (;;) {
    const rows = await tx.db
      .select()
      .from(table)
      .where(and(eq(table.agencyId, tx.actor.agencyId), isNull(table.hash)))
      .orderBy(asc(table.seq))
      .limit(BATCH);
    if (!rows.length) return sealed;
    const seals: { id: string; prev_hash: string; hash: string }[] = [];
    for (const row of rows) {
      const hash = chainHash(prev, row);
      seals.push({ id: row.id, prev_hash: prev, hash });
      prev = hash;
    }
    // One statement per batch (not one round trip per row); only rows still unsealed are written.
    await tx.db.execute(sql`
      UPDATE ${table} AS t SET prev_hash = v.prev_hash, hash = v.hash
      FROM jsonb_to_recordset(${JSON.stringify(seals)}::jsonb) AS v(id uuid, prev_hash text, hash text)
      WHERE t.id = v.id AND t.hash IS NULL`);
    sealed += rows.length;
  }
}

export interface ChainReport {
  readonly table: string;
  readonly sealed: number;
  readonly unsealed: number;
  readonly intact: boolean;
  /** The first row whose hash does not match, when the chain is broken. */
  readonly brokenAt: { readonly seq: number; readonly id: string } | null;
}

/** Recomputes the tenant's chain of one table. */
export async function verify(tx: Tx, name: ChainTable): Promise<ChainReport> {
  const table = TABLES[name];
  let prev = GENESIS;
  let sealed = 0;
  let after = 0;
  for (;;) {
    const rows = await tx.db
      .select()
      .from(table)
      .where(and(eq(table.agencyId, tx.actor.agencyId), isNotNull(table.hash), sql`${table.seq} > ${after}`))
      .orderBy(asc(table.seq))
      .limit(BATCH);
    if (!rows.length) break;
    for (const row of rows) {
      if (row.prevHash !== prev || chainHash(prev, row) !== row.hash) {
        return {
          table: name,
          sealed,
          unsealed: await unsealed(tx, name),
          intact: false,
          brokenAt: { seq: row.seq, id: row.id },
        };
      }
      prev = row.hash!;
      sealed += 1;
      after = row.seq;
    }
  }
  return { table: name, sealed, unsealed: await unsealed(tx, name), intact: true, brokenAt: null };
}

async function unsealed(tx: Tx, name: ChainTable): Promise<number> {
  const table = TABLES[name];
  const [row] = await tx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(table)
    .where(and(eq(table.agencyId, tx.actor.agencyId), isNull(table.hash)));
  return row?.n ?? 0;
}

export const CHAIN_TABLES = Object.keys(TABLES) as ChainTable[];
