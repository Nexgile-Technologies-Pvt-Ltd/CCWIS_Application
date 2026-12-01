/**
 * CW-ASMT-003 (client: "the same relationship twice while another is missing"): two people have
 * one relationship. Recording it again on the case or intake replaces it (`setRelationship`), but
 * the CPS case's "Record relationship" adds a row, so a pair could hold two live rows (often one
 * each way, "A mother of B" and "B child of A"); lists showed that pair twice, and a screen that
 * picks one row per person could show the older one. Reads keep the latest row of each pair.
 */
export function latestPerPair<
  T extends { readonly personAId: string; readonly personBId: string; readonly createdAt: Date },
>(rows: readonly T[]): T[] {
  const key = (r: T) => [r.personAId, r.personBId].sort().join('|');
  const latest = new Map<string, T>();
  for (const r of rows) {
    const k = key(r);
    const seen = latest.get(k);
    if (!seen || r.createdAt.getTime() > seen.createdAt.getTime()) latest.set(k, r);
  }
  // In the rows' own order (the first row of each kept pair's position is not needed).
  return rows.filter((r) => latest.get(key(r)) === r);
}
