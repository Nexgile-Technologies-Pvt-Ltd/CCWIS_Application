/**
 * Demo validation video 15b (B14, YTP FINANCIAL EMPOWERMENT): a currency field is typed in dollars
 * ("2500.50") and stored as integer cents (250050), as the engineering standard keeps money.
 */

/** A stored value in cents as the dollars text an input shows ("" when there is none). */
export function centsToDollars(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return Number.isInteger(value) && value % 100 === 0 ? String(value / 100) : (value / 100).toFixed(2);
}

/** The dollars an input gives as integer cents; empty is null; text that is not a number stays NaN for validation. */
export function dollarsToCents(raw: string): number | null {
  if (raw.trim() === '') return null;
  const dollars = Number(raw);
  return Number.isFinite(dollars) ? Math.round(dollars * 100) : Number.NaN;
}
