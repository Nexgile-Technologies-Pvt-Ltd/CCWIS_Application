/**
 * Title IV-E foster care review periods (FD 11 img38; increment 170). Pure: dates are `YYYY-MM-DD`.
 *
 * - Period 1 starts on the removal date and ends on the last day of the month before the removal
 *   anniversary month (04/15/2020 → 03/31/2021); each later period runs a year from the first of
 *   that month (04/01/2021 → 03/31/2022).
 * - A voluntary placement's first period is the `firstPeriodDays` of the agreement (S3-MX "1st Redet
 *   (180 days)"); the next period ends at the annual boundary after it.
 * - Periods are listed up to the current one, or up to the exit from care: the period holding the
 *   exit ends on the exit date and none follows (FD 11 episode end, "02/25/2025 – 09/23/2025").
 * - Increment 191 (S3-MX r28–r31 "18 birthday"; IVE-FC-79): with `splitOn` (the day the child
 *   reaches the age limit, `ive.settings` age-limit-period `split`), the period holding that day ends
 *   the day before it and the next period starts on it, so the age and 18–21 criteria are evaluated
 *   from the birthday; the annual boundaries do not move and later periods are numbered on.
 */
export interface ReviewPeriod {
  readonly periodNo: number;
  readonly start: string;
  readonly end: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);

export function addDays(date: string, days: number): string {
  return iso(new Date(parse(date).getTime() + days * 86_400_000));
}

/** The last day of the month `months` after the month of `date`. */
export function monthEnd(date: string, months = 0): string {
  const d = parse(date);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0)));
}

export function reviewPeriods(
  removedOn: string,
  exitOn: string | null,
  today: string,
  firstPeriodDays: number,
  splitOn: string | null = null,
): ReviewPeriod[] {
  const last = exitOn && exitOn < today ? exitOn : today;
  const out: ReviewPeriod[] = [];
  // The annual boundaries: the month-end before each removal anniversary month.
  const annual = (n: number) => monthEnd(removedOn, 12 * n - 1);
  let start = removedOn;
  let end = firstPeriodDays > 0 ? addDays(removedOn, firstPeriodDays - 1) : annual(1);
  for (let n = 1; start <= last && n <= 100; n++) {
    // The birthday falls inside this period (not on its first day): it ends the day before.
    const cut = splitOn && splitOn > start && splitOn <= end ? addDays(splitOn, -1) : end;
    out.push({ periodNo: n, start, end: exitOn && exitOn < cut ? exitOn : cut });
    if (exitOn && exitOn <= cut) break;
    start = addDays(cut, 1);
    if (cut !== end) continue;
    let k = 1;
    while (annual(k) < start) k++;
    end = annual(k);
  }
  return out;
}

/**
 * Increment 191: the review period as it would be without the birthday split — the window in which
 * the yearly court finding (REFPP) is looked for, so a short period before the birthday is not judged
 * on its own days alone. Also gives the period's number before the split (a voluntary first period).
 */
export function annualPeriodOf(removedOn: string, firstPeriodDays: number, on: string): ReviewPeriod {
  return reviewPeriods(removedOn, null, on < removedOn ? removedOn : on, firstPeriodDays).at(-1)!;
}

/**
 * Increment 191: where a period's yearly court finding is looked for. A period split at the birthday
 * looks across its whole annual period (the part before the birthday until the annual end, unless
 * the episode ended in it); any other period looks within itself.
 */
export function findingWindow(
  period: { readonly start: string; readonly end: string },
  annual: ReviewPeriod,
  splitOn: string | null,
): { start: string; end: string } {
  if (!splitOn || splitOn <= annual.start || splitOn > annual.end) return { ...period };
  return { start: annual.start, end: period.end === addDays(splitOn, -1) ? annual.end : period.end };
}

/** The day a child born on `birthDate` reaches `years` (29 February → 1 March in other years). */
export function birthdayAt(birthDate: string, years: number): string {
  const y = Number(birthDate.slice(0, 4)) + years;
  const md = birthDate.slice(5);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return md === '02-29' && !leap ? `${y}-03-01` : `${y}-${md}`;
}

/** The redetermination is due the configured days after the review period END (FD 11). */
export function redeterminationDue(periodEnd: string, dueDays: number): Date {
  return new Date(Date.parse(`${addDays(periodEnd, dueDays)}T12:00:00Z`));
}
