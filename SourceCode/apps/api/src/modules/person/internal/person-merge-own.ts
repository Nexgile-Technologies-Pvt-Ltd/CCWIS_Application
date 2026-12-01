import { relationship } from '@ccwis/db';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  type MergeMove,
  type MergePair,
  type PersonMergeHandler,
  repointHandler,
  restoreMoves,
} from '../../../common/person-repoint.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

const MODULE = 'person';
const section = (table: string, label: string) => ({
  table: `person.${table}`,
  column: 'person_id',
  label,
  softDelete: true,
});

/**
 * Increment 158: the person's own profile sections move to the survivor as they are (their history
 * keeps its dates; nothing is combined field by field). The survivor's demographics stay.
 */
const sections = repointHandler(MODULE, [
  section('person_name', 'other name'),
  section('person_identifier', 'identifier'),
  section('person_address', 'address'),
  section('contact_method', 'contact method'),
  section('education_record', 'education record'),
  section('health_record', 'health record'),
  section('income_record', 'income record'),
  section('worker_safety', 'worker safety record'),
  section('program_assignment', 'program assignment'),
  // Increment 213: the quick person history follows the person (unmerge moves it back).
  section('quick_person_log', 'quick person history entry'),
]);

const live = isNull(relationship.deletedAt);

/**
 * Relationships: one between the two people is retired (it would relate the survivor to itself),
 * and so is one the survivor already has with the same other person (either direction); the rest
 * move to the survivor.
 */
async function mergeRelationships(tx: Tx, pair: MergePair): Promise<MergeMove[]> {
  const { mergedId, survivorId } = pair;
  const rows = await tx.db
    .select({ id: relationship.id, a: relationship.personAId, b: relationship.personBId })
    .from(relationship)
    .where(and(live, or(eq(relationship.personAId, mergedId), eq(relationship.personBId, mergedId))));
  if (!rows.length) return [];
  const others = rows.map((r) => (r.a === mergedId ? r.b : r.a)).filter((o) => o !== survivorId);
  const survivorRels = others.length
    ? await tx.db
        .select({ id: relationship.id, a: relationship.personAId, b: relationship.personBId })
        .from(relationship)
        .where(
          and(
            live,
            or(
              and(eq(relationship.personAId, survivorId), inArray(relationship.personBId, others)),
              and(eq(relationship.personBId, survivorId), inArray(relationship.personAId, others)),
            ),
          ),
        )
    : [];
  const keptFor = new Map(survivorRels.map((r) => [r.a === survivorId ? r.b : r.a, r.id]));
  const retired: { id: string; keptId: string | null }[] = [];
  const moveA: string[] = [];
  const moveB: string[] = [];
  for (const r of rows) {
    const other = r.a === mergedId ? r.b : r.a;
    if (other === survivorId) retired.push({ id: r.id, keptId: null });
    else if (keptFor.has(other)) retired.push({ id: r.id, keptId: keptFor.get(other)! });
    else (r.a === mergedId ? moveA : moveB).push(r.id);
  }
  const stamp = { updatedAt: tx.now, updatedBy: tx.actor.userId, version: sql`${relationship.version} + 1` };
  const out: MergeMove[] = [];
  const base = { module: MODULE, table: 'person.relationship', from: mergedId, to: survivorId };
  if (retired.length) {
    for (const r of retired)
      await tx.db
        .update(relationship)
        .set({ ...stamp, deletedAt: tx.now })
        .where(and(eq(relationship.id, r.id), live));
    out.push({
      op: 'retire',
      module: MODULE,
      table: 'person.relationship',
      column: 'person_a_id',
      rows: retired,
    });
  }
  for (const [column, ids, set] of [
    ['person_a_id', moveA, { personAId: survivorId }],
    ['person_b_id', moveB, { personBId: survivorId }],
  ] as const) {
    if (!ids.length) continue;
    await tx.db
      .update(relationship)
      .set({ ...stamp, ...set })
      .where(inArray(relationship.id, [...ids]));
    out.push({ op: 'repoint', ...base, column, ids: [...ids] });
  }
  return out;
}

/** The person module's own tables (registered first by the merge service). */
export const ownMergeHandler: PersonMergeHandler = {
  module: MODULE,
  columns: [...sections.columns, 'person.relationship.person_a_id', 'person.relationship.person_b_id'],
  async merge(tx, pair) {
    return [...(await sections.merge(tx, pair)), ...(await mergeRelationships(tx, pair))];
  },
  async restore(tx, moves) {
    const own = moves.filter((m) => m.module === MODULE);
    for (const m of own)
      if (!m.table.startsWith('person.')) throw new Error(`person cannot restore ${m.table}`);
    await restoreMoves(tx, own);
  },
};
