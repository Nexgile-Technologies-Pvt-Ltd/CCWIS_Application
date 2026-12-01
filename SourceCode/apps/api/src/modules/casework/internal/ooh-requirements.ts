import type { Scalar } from '@ccwis/engine-rules';
import { factMatches, type OohFact } from './ooh-fact-port.js';

/**
 * Increment 233 (OOH-2, 3, 4; B6, B12, B15): the pure evaluator of `casework.ooh-requirements`.
 * No clock and no database: today, the child's dates and the facts come in, the checklist goes
 * out. Dates are `YYYY-MM-DD` strings in the agency's time zone; the arithmetic is on day numbers.
 */
export const OOH_REQUIREMENTS_TABLE = 'casework.ooh-requirements';
export const OOH_PHASE_KEYS = ['entry', 'first-60', 'ongoing', 'next-step'] as const;
export type OohPhaseKey = (typeof OOH_PHASE_KEYS)[number];

/** One row of the table, typed. */
export interface OohRequirementRow {
  readonly phase: OohPhaseKey;
  readonly item: string;
  readonly label: string;
  readonly order: number;
  /** One fact key, or alternatives separated by `|`. */
  readonly fact: string;
  readonly anchor: 'removal' | 'placement';
  readonly offsetDays: number | null;
  readonly recurrenceMonths: number;
  readonly countFrom: 'ever' | 'anchor';
  readonly minAge: number | null;
  readonly maxAge: number | null;
  readonly dueSoonDays: number;
  readonly link: string;
}

/**
 * done: met (a recurring item: met and not yet due again); due: still to do (with or without a due
 * date); overdue: past its due date; not-applicable: the table's conditions (age) leave it out;
 * not-tracked: no fact source reports it yet; no-access: the viewer may not read its source.
 */
export type OohItemStatus = 'done' | 'due' | 'overdue' | 'not-applicable' | 'not-tracked' | 'no-access';

export interface OohRequirementItem {
  readonly phase: OohPhaseKey;
  readonly item: string;
  readonly label: string;
  readonly order: number;
  readonly link: string;
  readonly status: OohItemStatus;
  /** The due date (a recurring item: the next one); null when the rule has none or it cannot be counted yet. */
  readonly dueOn: string | null;
  /** Due within the row's due-soon window (status due only). */
  readonly dueSoon: boolean;
  /** The day of the latest record that meets it; null when none, or the record has no date. */
  readonly completedOn: string | null;
  readonly evidence: {
    readonly label: string;
    readonly on: string | null;
    readonly recordId: string | null;
  } | null;
  readonly recurrenceMonths: number;
  /** Plain-language status line, e.g. "Due by 2026-11-30". */
  readonly detail: string;
}

/** The child's dates the due rules count from. */
export interface OohChildDates {
  readonly childPersonId: string;
  readonly birthDate: string | null;
  /** The removal date of the child's current removal. */
  readonly removalOn: string;
  /** The start of the current placement or living arrangement, or null. */
  readonly placementOn: string | null;
  readonly today: string;
}

/** Which fact keys a registered source reports, and which of those the viewer may read. */
export interface OohFactAvailability {
  tracked(fact: string): boolean;
  visible(fact: string): boolean;
}

const num = (v: Scalar | undefined): number | null => (typeof v === 'number' ? v : null);

/** The table's outputs for one phase as typed rows, in their order. */
export function parseRows(phase: OohPhaseKey, outputs: readonly Readonly<Record<string, Scalar>>[]) {
  return outputs
    .map((o, i): OohRequirementRow => ({
      phase,
      item: String(o['item'] ?? ''),
      label: String(o['label'] ?? o['item'] ?? ''),
      order: num(o['order']) ?? i + 1,
      fact: String(o['fact'] ?? ''),
      anchor: o['anchor'] === 'placement' ? 'placement' : 'removal',
      offsetDays: num(o['offsetDays']),
      recurrenceMonths: num(o['recurrenceMonths']) ?? 0,
      countFrom: o['countFrom'] === 'ever' ? 'ever' : 'anchor',
      minAge: num(o['minAge']),
      maxAge: num(o['maxAge']),
      dueSoonDays: num(o['dueSoonDays']) ?? 0,
      link: String(o['link'] ?? ''),
    }))
    .filter((r) => r.item && r.fact)
    .sort((a, b) => a.order - b.order);
}

// ---- Day arithmetic on YYYY-MM-DD (proleptic Gregorian, no time zone) -------------------------

/** Days since 1970-01-01 (H. Hinnant's days_from_civil). */
export function dayNumber(ymd: string): number {
  const [y0, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromDayNumber(n: number): string {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const addDays = (ymd: string, days: number) => fromDayNumber(dayNumber(ymd) + days);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** The same day n months later; the 31st becomes the month's last day. */
export function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = daysBetween(
    `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-01`,
    nm === 12
      ? `${String(ny + 1).padStart(4, '0')}-01-01`
      : `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-01`,
  );
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Age in whole years on a day. */
export function ageAt(birthDate: string, on: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

const later = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));

// ---- Evaluation -------------------------------------------------------------------------------

/** Evaluates one row for one child from the facts of the case. */
export function evaluateItem(
  row: OohRequirementRow,
  facts: readonly OohFact[],
  child: OohChildDates,
  available: OohFactAvailability,
): OohRequirementItem {
  const base = {
    phase: row.phase,
    item: row.item,
    label: row.label,
    order: row.order,
    link: row.link,
    recurrenceMonths: row.recurrenceMonths,
  };
  const out = (
    status: OohItemStatus,
    detail: string,
    extra: Partial<Pick<OohRequirementItem, 'dueOn' | 'dueSoon' | 'completedOn' | 'evidence'>> = {},
  ): OohRequirementItem => ({
    ...base,
    status,
    dueOn: extra.dueOn ?? null,
    dueSoon: extra.dueSoon ?? false,
    completedOn: extra.completedOn ?? null,
    evidence: extra.evidence ?? null,
    detail,
  });

  // Conditions in the table (Q-A2: no manual waiver; the age decides).
  if (row.minAge !== null || row.maxAge !== null) {
    if (!child.birthDate) return out('not-applicable', 'No date of birth: the age is not known.');
    const age = ageAt(child.birthDate, child.today);
    if (row.minAge !== null && age < row.minAge)
      return out('not-applicable', `Applies from age ${row.minAge}.`);
    if (row.maxAge !== null && age > row.maxAge)
      return out('not-applicable', `Applies up to age ${row.maxAge}.`);
  }

  const keys = row.fact
    .split('|')
    .map((k) => k.trim())
    .filter(Boolean);
  const tracked = keys.filter((k) => available.tracked(k));
  if (!tracked.length) return out('not-tracked', 'Not tracked yet.');
  if (!tracked.some((k) => available.visible(k)))
    return out('no-access', 'You do not have access to these records.');

  let anchorOn = row.anchor === 'placement' ? child.placementOn : child.removalOn;
  if (row.minAge !== null && child.birthDate && anchorOn)
    anchorOn = later(anchorOn, addMonths(child.birthDate, 12 * row.minAge));

  const matching = facts.filter(
    (f) =>
      keys.some((k) => factMatches(k, f.fact)) &&
      (f.childPersonId === null || f.childPersonId === child.childPersonId) &&
      (f.on === null || f.on <= child.today) &&
      // A record with no date cannot be placed before or after the anchor: it counts.
      (row.countFrom === 'ever' || f.on === null || (anchorOn !== null && f.on >= anchorOn)),
  );
  const dated = matching.filter((f) => f.on !== null).sort((a, b) => (a.on! < b.on! ? 1 : -1));
  const latest = dated[0] ?? matching[0] ?? null;
  const evidence = latest ? { label: latest.label, on: latest.on, recordId: latest.recordId ?? null } : null;
  const completedOn = dated[0]?.on ?? null;
  const waiting =
    row.anchor === 'placement' ? 'Counts from the placement: no placement yet.' : 'Not started.';

  const timed = (dueOn: string | null, metDetail: string | null) => {
    if (!dueOn) return out('due', anchorOn ? 'To do.' : waiting, { completedOn, evidence });
    if (child.today > dueOn) return out('overdue', `Was due by ${dueOn}.`, { dueOn, completedOn, evidence });
    const left = daysBetween(child.today, dueOn);
    if (metDetail && left > row.dueSoonDays) return out('done', metDetail, { dueOn, completedOn, evidence });
    return out('due', `Due by ${dueOn}.`, { dueOn, dueSoon: left <= row.dueSoonDays, completedOn, evidence });
  };

  if (row.recurrenceMonths <= 0) {
    const dueOn = anchorOn && row.offsetDays !== null ? addDays(anchorOn, row.offsetDays) : null;
    if (latest)
      return out('done', completedOn ? `Recorded on ${completedOn}.` : 'Recorded.', {
        dueOn,
        completedOn,
        evidence,
      });
    return timed(dueOn, null);
  }

  // Recurring: due again recurrenceMonths after the last dated record; the first one is due
  // offsetDays after the anchor, or one period after it when the row gives no offset.
  const last = dated[0]?.on ?? null;
  const nextDue = last
    ? addMonths(last, row.recurrenceMonths)
    : anchorOn
      ? row.offsetDays !== null
        ? addDays(anchorOn, row.offsetDays)
        : addMonths(anchorOn, row.recurrenceMonths)
      : null;
  return timed(nextDue, last ? `Recorded on ${last}; next due by ${nextDue}.` : null);
}

/** Evaluates the rows of one phase for one child. */
export function evaluateChecklist(
  rows: readonly OohRequirementRow[],
  facts: readonly OohFact[],
  child: OohChildDates,
  available: OohFactAvailability,
): OohRequirementItem[] {
  return rows.map((r) => evaluateItem(r, facts, child, available));
}

/** Counts by status, for the widget's header ("3 of 9 done"). */
export function tally(items: readonly OohRequirementItem[]) {
  const by = (s: OohItemStatus) => items.filter((i) => i.status === s).length;
  return {
    total: items.length,
    done: by('done'),
    due: by('due'),
    overdue: by('overdue'),
    notApplicable: by('not-applicable'),
    notTracked: by('not-tracked'),
    noAccess: by('no-access'),
  };
}

/** Open items with a due date, nearest first (overdue first, as they are earliest). */
export function nearestDue(
  items: readonly (OohRequirementItem & { childPersonId: string })[],
  limit: number,
) {
  return items
    .filter((i) => (i.status === 'due' || i.status === 'overdue') && i.dueOn)
    .sort((a, b) => (a.dueOn! < b.dueOn! ? -1 : a.dueOn! > b.dueOn! ? 1 : a.order - b.order))
    .slice(0, limit);
}
