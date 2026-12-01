/**
 * Increment 214 (owner Q8, 2026-11-04): the one identifier on screen is "Person ID", the person's
 * sequence number (`person_number_seq`). The text `personNumber` (e.g. P-26-00005) stays in extracts
 * and history; it is shown only where an older payload has no sequence number.
 */
export function personIdOf(p: {
  readonly personNumberSeq?: number | null;
  readonly personNumber?: string | null;
}): string {
  if (p.personNumberSeq !== undefined && p.personNumberSeq !== null) return String(p.personNumberSeq);
  return p.personNumber ?? '';
}
