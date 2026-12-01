/**
 * Increment 213 (C-1.3, "Age at referral"): age in whole years on a date (ISO date or date-time),
 * or null without a date of birth.
 */
export function ageOn(birthDate: string | null | undefined, on: string | null | undefined): number | null {
  if (!birthDate || !on) return null;
  const [by, bm, bd] = birthDate.slice(0, 10).split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.slice(0, 10).split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
