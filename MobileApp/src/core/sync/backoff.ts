/**
 * Exponential backoff with full jitter, from the minimum to the maximum, reset by any success
 * (Spec, tech §3.2: 5 s to 15 minutes; values from mobile.settings).
 */
export function fullJitterMs(attempt: number, minSeconds: number, maxSeconds: number, random: () => number = Math.random): number {
  const cap = Math.min(maxSeconds, minSeconds * 2 ** Math.max(0, attempt)) * 1000;
  return Math.max(minSeconds * 1000, Math.round(random() * cap));
}
