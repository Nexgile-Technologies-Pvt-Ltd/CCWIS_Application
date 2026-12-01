import { ValidationError } from '@ccwis/contracts';
import { type SQL, sql } from 'drizzle-orm';
import type { Tx } from '../infrastructure/unit-of-work.js';

/**
 * Increment 158 (F5, person merge): the shared re-point helper. Each module that holds person ids
 * describes its own tables declaratively (`RepointSpec`) and registers a handler with the person
 * module (`PERSON_MERGE_REGISTRY`); the person module never writes another module's tables. A merge
 * runs in one transaction; every change is returned as a `MergeMove` and stored on the merge record,
 * so an unmerge restores exactly that, in reverse order.
 */
export interface MergePair {
  readonly survivorId: string;
  readonly mergedId: string;
}

/** One recorded change. `table` is `schema.table`; ids are row ids. */
export type MergeMove =
  /** The rows' column changed from `from` to `to`. */
  | { op: 'repoint'; module: string; table: string; column: string; from: string; to: string; ids: string[] }
  /** Array column: `from` was replaced by `to`, or removed where the row already held `to` (had). */
  | {
      op: 'array';
      module: string;
      table: string;
      column: string;
      from: string;
      to: string;
      rows: { id: string; had: boolean }[];
    }
  /** Duplicate rows soft-deleted because the survivor already had the same row (`keptId`). */
  | {
      op: 'retire';
      module: string;
      table: string;
      column: string;
      rows: { id: string; keptId: string | null }[];
    }
  /** Values of a retired row added to the kept row's array (e.g. its roles on a case). */
  | { op: 'union'; module: string; table: string; column: string; id: string; added: string[] };

export interface PersonMergeHandler {
  readonly module: string;
  /** `schema.table.column` the handler covers (the coverage test compares it with the database). */
  readonly columns: readonly string[];
  merge(tx: Tx, pair: MergePair): Promise<MergeMove[]>;
  restore(tx: Tx, moves: readonly MergeMove[]): Promise<void>;
}

/** A reference to a row of the spec's table, re-pointed when that row is retired as a duplicate. */
export interface DependentRef {
  readonly table: string;
  readonly column: string;
  readonly array?: boolean;
}

export interface RepointSpec {
  readonly table: string;
  readonly column: string;
  /** What the row is, for messages ("removal episode"). */
  readonly label: string;
  /** A uuid[] of person ids rather than one id. */
  readonly array?: boolean;
  /** The table has deleted_at: only live rows move (deleted ones stay as history). */
  readonly softDelete?: boolean;
  /** Only rows with these column values (e.g. a document's subject type). */
  readonly where?: Readonly<Record<string, string>>;
  /** Survivor already has a live row with the same values: retire the merged person's row. */
  readonly sameAs?: readonly string[];
  /** Survivor already has a row with the same values (a unique index): refuse the merge. */
  readonly uniqueWith?: readonly string[];
  /** On retiring, these array columns of the retired row are added to the kept row. */
  readonly unionArrays?: readonly string[];
  /** On retiring, references to the retired row move to the kept row. */
  readonly dependents?: readonly DependentRef[];
}

const tbl = (name: string): SQL => {
  const [schema, table] = name.split('.');
  if (!schema || !table) throw new Error(`Table ${name} must be schema.table`);
  return sql`${sql.identifier(schema)}.${sql.identifier(table)}`;
};
const col = (name: string, alias?: string): SQL =>
  alias ? sql`${sql.identifier(alias)}.${sql.identifier(name)}` : sql`${sql.identifier(name)}`;
const stamp = (tx: Tx): SQL =>
  sql`updated_at = ${tx.now}, updated_by = ${tx.actor.userId}, version = version + 1`;
const filters = (s: RepointSpec, alias: string): SQL => {
  const parts: SQL[] = [];
  if (s.softDelete) parts.push(sql` AND ${col('deleted_at', alias)} IS NULL`);
  for (const [k, v] of Object.entries(s.where ?? {})) parts.push(sql` AND ${col(k, alias)} = ${v}`);
  return sql.join(parts, sql``);
};
const same = (cols: readonly string[]): SQL =>
  sql.join(
    cols.map((c) => sql` AND ${col(c, 's')} IS NOT DISTINCT FROM ${col(c, 'm')}`),
    sql``,
  );
const idList = (ids: readonly string[]): SQL =>
  sql`(${sql.join(
    ids.map((i) => sql`${i}::uuid`),
    sql`, `,
  )})`;

async function rows<T>(tx: Tx, q: SQL): Promise<T[]> {
  const r = (await tx.db.execute(q)) as unknown as { rows: T[] };
  return r.rows;
}

/** Refuses the merge when moving a row would collide with one of the survivor's (a unique index). */
async function assertNoCollision(tx: Tx, s: RepointSpec, pair: MergePair): Promise<void> {
  if (!s.uniqueWith?.length) return;
  const hit = await rows<Record<string, unknown>>(
    tx,
    sql`SELECT ${sql.join(
      s.uniqueWith.map((c) => col(c, 'm')),
      sql`, `,
    )} FROM ${tbl(s.table)} m
      WHERE ${col(s.column, 'm')} = ${pair.mergedId}${filters(s, 'm')}
        AND EXISTS (SELECT 1 FROM ${tbl(s.table)} s
                    WHERE ${col(s.column, 's')} = ${pair.survivorId}${same(s.uniqueWith)})
      LIMIT 1`,
  );
  if (!hit[0]) return;
  const facts = s.uniqueWith.map((c) => `${c.replace(/_/g, ' ')} ${String(hit[0]![c])}`).join(', ');
  const message = `Both people have a ${s.label} for the same record (${facts}). Correct one of them before merging.`;
  throw new ValidationError(message, [{ field: 'mergedId', code: 'MERGE_CONFLICT', message }]);
}

/** Moves references to a retired row onto the kept row (scalar and array references). */
async function moveDependents(
  tx: Tx,
  module: string,
  s: RepointSpec,
  retiredId: string,
  keptId: string,
): Promise<MergeMove[]> {
  const out: MergeMove[] = [];
  for (const d of s.dependents ?? []) {
    if (d.array) {
      const hit = await rows<{ id: string; had: boolean }>(
        tx,
        sql`SELECT id, ${keptId}::uuid = ANY(${col(d.column)}) AS had FROM ${tbl(d.table)}
            WHERE ${retiredId}::uuid = ANY(${col(d.column)})`,
      );
      if (!hit.length) continue;
      await replaceInArrays(tx, d.table, d.column, retiredId, keptId, hit);
      out.push({
        op: 'array',
        module,
        table: d.table,
        column: d.column,
        from: retiredId,
        to: keptId,
        rows: hit,
      });
    } else {
      const ids = await rows<{ id: string }>(
        tx,
        sql`UPDATE ${tbl(d.table)} SET ${col(d.column)} = ${keptId}, ${stamp(tx)}
            WHERE ${col(d.column)} = ${retiredId} RETURNING id`,
      );
      if (ids.length)
        out.push({
          op: 'repoint',
          module,
          table: d.table,
          column: d.column,
          from: retiredId,
          to: keptId,
          ids: ids.map((r) => r.id),
        });
    }
  }
  return out;
}

async function replaceInArrays(
  tx: Tx,
  table: string,
  column: string,
  from: string,
  to: string,
  hit: readonly { id: string }[],
): Promise<void> {
  const c = col(column);
  await tx.db.execute(
    sql`UPDATE ${tbl(table)} SET ${c} = CASE WHEN ${to}::uuid = ANY(${c}) THEN array_remove(${c}, ${from}::uuid)
          ELSE array_replace(${c}, ${from}::uuid, ${to}::uuid) END, ${stamp(tx)}
        WHERE id IN ${idList(hit.map((h) => h.id))}`,
  );
}

/** Retires the merged person's rows the survivor already has (sameAs), with their references. */
async function retireDuplicates(
  tx: Tx,
  module: string,
  s: RepointSpec,
  pair: MergePair,
): Promise<MergeMove[]> {
  if (!s.sameAs?.length) return [];
  const live = s.softDelete ? sql` AND s.deleted_at IS NULL` : sql``;
  const dups = await rows<{ id: string; kept: string }>(
    tx,
    sql`SELECT m.id, (SELECT s.id FROM ${tbl(s.table)} s WHERE ${col(s.column, 's')} = ${pair.survivorId}${live}${same(s.sameAs)}
                      ORDER BY s.created_at LIMIT 1) AS kept
        FROM ${tbl(s.table)} m WHERE ${col(s.column, 'm')} = ${pair.mergedId}${filters(s, 'm')}`,
  );
  const out: MergeMove[] = [];
  const retired = dups.filter((d) => d.kept);
  for (const d of retired) {
    for (const a of s.unionArrays ?? []) {
      const added = await rows<{ v: string }>(
        tx,
        sql`SELECT DISTINCT unnest(m.${sql.identifier(a)}) AS v FROM ${tbl(s.table)} m WHERE m.id = ${d.id}
            EXCEPT SELECT unnest(k.${sql.identifier(a)}) FROM ${tbl(s.table)} k WHERE k.id = ${d.kept}`,
      );
      if (!added.length) continue;
      const values = added.map((r) => r.v);
      await tx.db.execute(
        sql`UPDATE ${tbl(s.table)} SET ${col(a)} = ${col(a)} || ARRAY[${sql.join(
          values.map((v) => sql`${v}`),
          sql`, `,
        )}], ${stamp(tx)} WHERE id = ${d.kept}`,
      );
      out.push({ op: 'union', module, table: s.table, column: a, id: d.kept, added: values });
    }
    out.push(...(await moveDependents(tx, module, s, d.id, d.kept)));
  }
  if (retired.length) {
    await tx.db.execute(
      sql`UPDATE ${tbl(s.table)} SET deleted_at = ${tx.now}, ${stamp(tx)} WHERE id IN ${idList(retired.map((d) => d.id))}`,
    );
    out.push({
      op: 'retire',
      module,
      table: s.table,
      column: s.column,
      rows: retired.map((d) => ({ id: d.id, keptId: d.kept })),
    });
  }
  return out;
}

async function repointSpec(tx: Tx, module: string, s: RepointSpec, pair: MergePair): Promise<MergeMove[]> {
  if (s.array) {
    const hit = await rows<{ id: string; had: boolean }>(
      tx,
      sql`SELECT m.id, ${pair.survivorId}::uuid = ANY(${col(s.column, 'm')}) AS had FROM ${tbl(s.table)} m
          WHERE ${pair.mergedId}::uuid = ANY(${col(s.column, 'm')})${filters(s, 'm')}`,
    );
    if (!hit.length) return [];
    await replaceInArrays(tx, s.table, s.column, pair.mergedId, pair.survivorId, hit);
    const move: MergeMove = {
      op: 'array',
      module,
      table: s.table,
      column: s.column,
      from: pair.mergedId,
      to: pair.survivorId,
      rows: hit,
    };
    return [move];
  }
  await assertNoCollision(tx, s, pair);
  const out = await retireDuplicates(tx, module, s, pair);
  const moved = await rows<{ id: string }>(
    tx,
    sql`UPDATE ${tbl(s.table)} m SET ${col(s.column)} = ${pair.survivorId}, ${stamp(tx)}
        WHERE ${col(s.column, 'm')} = ${pair.mergedId}${filters(s, 'm')} RETURNING m.id`,
  );
  if (moved.length)
    out.push({
      op: 'repoint',
      module,
      table: s.table,
      column: s.column,
      from: pair.mergedId,
      to: pair.survivorId,
      ids: moved.map((r) => r.id),
    });
  return out;
}

/** Undoes moves in reverse order. Rows changed since keep those later changes where they can. */
export async function restoreMoves(tx: Tx, moves: readonly MergeMove[]): Promise<void> {
  for (const m of [...moves].reverse()) {
    const t = tbl(m.table);
    const c = col(m.column);
    if (m.op === 'repoint') {
      if (m.ids.length)
        await tx.db.execute(
          sql`UPDATE ${t} SET ${c} = ${m.from}, ${stamp(tx)} WHERE id IN ${idList(m.ids)} AND ${c} = ${m.to}`,
        );
    } else if (m.op === 'array') {
      const replaced = m.rows.filter((r) => !r.had).map((r) => r.id);
      const removed = m.rows.filter((r) => r.had).map((r) => r.id);
      if (replaced.length)
        await tx.db.execute(
          sql`UPDATE ${t} SET ${c} = array_replace(${c}, ${m.to}::uuid, ${m.from}::uuid), ${stamp(tx)}
              WHERE id IN ${idList(replaced)} AND ${m.to}::uuid = ANY(${c})`,
        );
      if (removed.length)
        await tx.db.execute(
          sql`UPDATE ${t} SET ${c} = array_append(${c}, ${m.from}::uuid), ${stamp(tx)}
              WHERE id IN ${idList(removed)} AND NOT (${m.from}::uuid = ANY(${c}))`,
        );
    } else if (m.op === 'retire') {
      if (m.rows.length)
        await tx.db.execute(
          sql`UPDATE ${t} SET deleted_at = NULL, ${stamp(tx)} WHERE id IN ${idList(m.rows.map((r) => r.id))}`,
        );
    } else {
      await tx.db.execute(
        sql`UPDATE ${t} SET ${c} = ARRAY(SELECT x FROM unnest(${c}) x WHERE NOT (x = ANY(ARRAY[${sql.join(
          m.added.map((v) => sql`${v}`),
          sql`, `,
        )}]))), ${stamp(tx)} WHERE id = ${m.id}`,
      );
    }
  }
}

/** A handler from declarative specs, run in order; restore accepts only this module's tables. */
export function repointHandler(module: string, specs: readonly RepointSpec[]): PersonMergeHandler {
  for (const s of specs)
    if (s.sameAs?.length && !s.softDelete) throw new Error(`${s.table}: sameAs needs soft delete`);
  const tables = new Set(specs.flatMap((s) => [s.table, ...(s.dependents ?? []).map((d) => d.table)]));
  return {
    module,
    columns: specs.map((s) => `${s.table}.${s.column}`),
    async merge(tx, pair) {
      const out: MergeMove[] = [];
      for (const s of specs) out.push(...(await repointSpec(tx, module, s, pair)));
      return out;
    },
    restore(tx, moves) {
      const own = moves.filter((m) => m.module === module);
      for (const m of own) if (!tables.has(m.table)) throw new Error(`${module} cannot restore ${m.table}`);
      return restoreMoves(tx, own);
    },
  };
}
