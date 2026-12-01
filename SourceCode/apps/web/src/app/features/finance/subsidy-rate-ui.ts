import type { KitTone } from '@ccwis/design/angular';
import type { SubsidyProgram, SubsidyRatePeriod, SubsidyRatesView } from '../../core/api/subsidy-rate-api';

/**
 * Increment 275: what the rate periods' screens say, pure. The server checks every rule; the
 * dialog's daily rate and default end only preview what it will store (`finance.subsidy-parameters`).
 */

/** The grid's status words (GAP3-12, GAP3-16, ADP3-37…3-40); the word is always shown, never colour alone. */
const STATUS: Readonly<Record<string, readonly [string, KitTone]>> = {
  incomplete: ['Incomplete', 'neutral'],
  review: ['Review', 'info'],
  approved: ['Approved', 'success'],
  denied: ['Denied', 'warning'],
};

export function rateStatus(p: Pick<SubsidyRatePeriod, 'status' | 'endEarly'>): {
  text: string;
  tone: KitTone;
} {
  const [text, tone] = STATUS[p.status] ?? [p.status, 'neutral'];
  return { text: p.endEarly ? 'Review (early end)' : text, tone };
}

/** Cents as dollars: 55000 → "$550.00". */
export const usd = (cents: number): string =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** "550", "550.5", "$1,250.00" → cents; null when it is not an amount. */
export function parseDollars(text: string): number | null {
  const t = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

type Params = NonNullable<SubsidyRatesView['parameters']>;

/** Q9 preview: monthly × 12 / 365, rounded half up to a cent (the server's rule). */
export function dailyCents(monthlyCents: number, p: Pick<Params, 'monthsPerYear' | 'daysPerYear'>): number {
  return Math.floor((2 * monthlyCents * p.monthsPerYear + p.daysPerYear) / (2 * p.daysPerYear));
}

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The default end for a begin date: 1 year − 1 day, at most `rateMaxDays` (GAP3-11, ADP3-36). */
export function defaultEnd(beginOn: string, p: Pick<Params, 'rateDefaultYears' | 'rateMaxDays'>): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(beginOn)) return '';
  const [y, m, d] = beginOn.split('-').map(Number) as [number, number, number];
  const yearLater = Date.UTC(y + p.rateDefaultYears, m - 1, d) - 86_400_000;
  const longest = day(beginOn) + (p.rateMaxDays - 1) * 86_400_000;
  return iso(Math.min(yearLater, longest));
}

/** The labels that differ by program (the guardianship video's words and the adoption video's). */
export const PROGRAM_WORDS: Readonly<
  Record<
    SubsidyProgram,
    {
      readonly title: string;
      readonly start: string;
      readonly end: string;
      readonly begin: string;
      readonly finish: string;
      readonly amount: string;
      readonly parent: string;
    }
  >
> = {
  guardianship: {
    title: 'Rate list',
    start: 'Guardianship start date',
    end: 'Guardianship end date',
    begin: 'Rate begin date',
    finish: 'Rate end date',
    amount: 'Negotiated monthly amount',
    parent: 'Guardian',
  },
  adoption: {
    title: 'Adoption subsidy rates',
    start: 'Agreement start date',
    end: 'Agreement end date',
    begin: 'Start date',
    finish: 'End date',
    amount: 'Monthly payment amount',
    parent: 'Adoptive parent',
  },
};
