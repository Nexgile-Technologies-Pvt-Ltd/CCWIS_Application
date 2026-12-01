import { ValidationError } from '@ccwis/contracts';

export type PlanOption = 'percentage' | 'monthly-amount' | 'number-of-months';

export interface PlanTerms {
  readonly percent: number;
  readonly monthlyCents: number;
  readonly months: number;
  readonly endOn: string;
}

/** An ISO date plus whole months (the day of month kept, or the month's last day). */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/**
 * Increment 169 (FD 14 image 9, Payment Plan Details): the worker sets one of Percentage, Monthly
 * Amount or Number of Months; the others follow from the balance, and the end date from the start
 * date (the screenshot: $50.00 owed, $10.00 a month, 20%, 5 months, 11/01/2025 to 04/01/2026).
 * Percentages are whole numbers; a monthly amount is rounded up to the cent so the plan never ends
 * short.
 */
export function planTerms(
  option: PlanOption,
  value: number,
  balanceCents: number,
  startOn: string,
): PlanTerms {
  const bad = (message: string) =>
    new ValidationError(message, [{ field: 'value', code: 'INVALID', message }]);
  if (balanceCents <= 0) throw bad('There is no balance to plan.');
  if (!Number.isInteger(value) || value <= 0) throw bad('Enter a whole number greater than zero.');
  let monthlyCents: number;
  let months: number;
  if (option === 'percentage') {
    if (value > 100) throw bad('A percentage is at most 100.');
    monthlyCents = Math.ceil((balanceCents * value) / 100);
    months = Math.ceil(balanceCents / monthlyCents);
  } else if (option === 'monthly-amount') {
    if (value > balanceCents) throw bad('The monthly amount cannot be more than the balance.');
    monthlyCents = value;
    months = Math.ceil(balanceCents / monthlyCents);
  } else {
    if (value > 600) throw bad('A plan is at most 600 months.');
    monthlyCents = Math.ceil(balanceCents / value);
    months = value;
  }
  const percent = option === 'percentage' ? value : Math.round((monthlyCents * 100) / balanceCents);
  return { percent, monthlyCents, months, endOn: addMonths(startOn, months) };
}
