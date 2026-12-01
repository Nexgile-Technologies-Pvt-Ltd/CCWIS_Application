import { person } from '@ccwis/db';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

/** Increment 158: a merged duplicate is read-only; changes go to the survivor. */
export const MERGED_READ_ONLY = 'This record was merged into another person and cannot be changed.';

/** The survivor a merged record points to, for its banner ("merged into <survivor>"). */
export async function mergedInto(tx: Tx, survivorId: string | null) {
  if (!survivorId) return null;
  const [s] = await tx.db
    .select({
      id: person.id,
      personNumber: person.personNumber,
      personNumberSeq: person.personNumberSeq,
      givenName: person.givenName,
      familyName: person.familyName,
    })
    .from(person)
    .where(eq(person.id, survivorId));
  return s
    ? {
        id: s.id,
        personNumber: s.personNumber,
        personNumberSeq: s.personNumberSeq,
        name: `${s.givenName} ${s.familyName}`,
      }
    : null;
}
