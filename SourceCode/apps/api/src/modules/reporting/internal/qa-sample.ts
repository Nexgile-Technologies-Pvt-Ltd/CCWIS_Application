/**
 * A seeded random sample (QA case review, FR6.5; increment 52). The same candidates, seed and size
 * always give the same sample, so an auditor can reproduce it from the cycle's recorded seed.
 * mulberry32 is enough for sampling; it is not used for anything secret.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * A stratified sample (increment 63, Q52-1): `perGroup` ids from each group, groups in key order,
 * each drawn with the cycle's seed plus the group's position, so the whole sample is reproducible.
 */
export function drawStratified(
  groups: ReadonlyMap<string, readonly string[]>,
  seed: number,
  perGroup: number,
): string[] {
  return [...groups.keys()]
    .sort()
    .flatMap((key, i) => drawSample(groups.get(key) ?? [], (seed + i) >>> 0, perGroup));
}

/** Draws `size` ids from the candidates (sorted first, so the input order does not matter). */
export function drawSample(candidates: readonly string[], seed: number, size: number): string[] {
  const pool = [...new Set(candidates)].sort();
  const random = mulberry32(seed);
  // Fisher–Yates, stopping once the sample is drawn.
  const n = Math.min(size, pool.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, n);
}
