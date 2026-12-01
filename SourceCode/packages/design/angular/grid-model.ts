/**
 * The shared grid's pure parts (increments 81–82): columns, filtering, sorting, highlighting, CSV
 * export and remembered preferences. No Angular, no DOM; the component wires them to the screen.
 */
export interface GridColumn<T> {
  readonly key: string;
  readonly label: string;
  readonly value: (row: T) => string;
  /** What to sort by when the shown text does not sort well (dates, numbers); defaults to `value`. */
  readonly sortValue?: (row: T) => string | number;
  /** Sortable unless `false` (action columns never sort). */
  readonly sortable?: boolean;
  /** Has a filter box unless `false` (action columns never filter). */
  readonly filterable?: boolean;
  /**
   * When set, the cell is a link to this route (the record's detail page). Increment 202: the route
   * may carry a query (`/app/cases/1?assessment=2`); an empty string shows the text without a link.
   */
  readonly link?: (row: T) => string;
  /**
   * Increment 202: a decorative icon before the cell's text (the words carry the meaning, so
   * meaning never depends on the icon or on colour alone). Null or empty shows none.
   */
  readonly icon?: (row: T) => string | null;
  /**
   * Increment 224 (intake redesign): show the cell's text as a pill in this tone (status words,
   * response). The words carry the meaning; null shows plain text.
   */
  readonly pill?: (row: T) => 'info' | 'success' | 'warning' | 'error' | 'neutral' | null;
  /** UI refresh phase 2: 'end' right-aligns a numeric column (amounts, counts) with even digits. */
  readonly align?: 'start' | 'end';
  /**
   * Unified pass (U-GRID): keep the cell on one line (IDs, dates, amounts). When left out, the grid
   * decides (`noWrap`): the first column, right-aligned columns and labels that name an ID, number,
   * date or time stay on one line.
   */
  readonly nowrap?: boolean;
  /** Unified pass (U-GRID): the column's smallest width (a CSS length, e.g. '12rem'); the grid has a default. */
  readonly minWidth?: string;
  /** Hidden until the user shows it from "Columns" (increment 82). */
  readonly hidden?: boolean;
  /** A button in the cell (increment 82): its label, what it does, and when it is unavailable. */
  readonly action?: {
    readonly label: (row: T) => string;
    readonly run: (row: T) => void;
    readonly disabled?: (row: T) => boolean;
    /** The button's accessible name when the label alone is ambiguous, e.g. "Choose SYN Oak". */
    readonly ariaLabel?: (row: T) => string;
  };
}

export type GridState = 'loading' | 'error' | 'ready';

/** Page sizes offered by every grid (product owner, 2026-10-16). */
export const GRID_PAGE_SIZES = [10, 25, 50, 100] as const;

export interface GridQuery {
  readonly search: string;
  readonly filters: Readonly<Record<string, string>>;
  readonly status: string | null;
  readonly sort: { readonly key: string; readonly dir: 1 | -1 } | null;
}

const has = (text: string, q: string) => text.toLowerCase().includes(q.trim().toLowerCase());

/** The rows that match the search, the column filters and the chosen status, sorted. */
export function queryRows<T>(
  rows: readonly T[],
  cols: readonly GridColumn<T>[],
  q: GridQuery,
  statusOf?: (row: T) => string,
): T[] {
  const data = cols.filter((c) => !c.action);
  const filters = Object.entries(q.filters).filter(([, v]) => v.trim());
  let out = rows.filter(
    (r) =>
      (!q.search.trim() || data.some((c) => has(c.value(r), q.search))) &&
      filters.every(([key, v]) => {
        const col = data.find((c) => c.key === key);
        return !col || has(col.value(r), v);
      }) &&
      (!q.status || !statusOf || statusOf(r) === q.status),
  );
  const col = data.find((c) => c.key === q.sort?.key);
  if (q.sort && col) {
    const by = col.sortValue ?? col.value;
    const dir = q.sort.dir;
    out = [...out].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      const order =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), undefined, { numeric: true });
      return order * dir;
    });
  }
  return out;
}

/** Each status with its count, in first-seen order, for the status buttons. */
export function statusCounts<T>(
  rows: readonly T[],
  statusOf: (row: T) => string,
): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const s = statusOf(r);
    if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, count }));
}

/** The text split around the search term, so matches can be marked. */
export function highlight(text: string, q: string): { text: string; match: boolean }[] {
  const term = q.trim();
  if (!term) return [{ text, match: false }];
  const out: { text: string; match: boolean }[] = [];
  const lower = text.toLowerCase();
  const t = term.toLowerCase();
  let at = 0;
  for (let i = lower.indexOf(t); i >= 0; i = lower.indexOf(t, i + t.length)) {
    if (i > at) out.push({ text: text.slice(at, i), match: false });
    out.push({ text: text.slice(i, i + t.length), match: true });
    at = i + t.length;
  }
  if (at < text.length) out.push({ text: text.slice(at), match: false });
  return out;
}

/** CSV of the given rows and columns (RFC 4180 quoting); action columns are left out. */
export function toCsv<T>(rows: readonly T[], cols: readonly GridColumn<T>[]): string {
  const data = cols.filter((c) => !c.action);
  const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [data.map((c) => cell(c.label)), ...rows.map((r) => data.map((c) => cell(c.value(r))))]
    .map((line) => line.join(','))
    .join('\r\n');
}

/** What a grid remembers per user and browser: page size, hidden columns, row density. */
export interface GridPrefs {
  readonly size?: number;
  readonly hidden?: readonly string[];
  readonly dense?: boolean;
  /** Unified pass (U-GRID): the column-filter row is shown (it also opens whenever a filter has a value). */
  readonly filters?: boolean;
}

export function readPrefs(storage: Storage | undefined, key: string): GridPrefs {
  try {
    const raw = storage?.getItem(`ccwis.grid.${key}`);
    return raw ? (JSON.parse(raw) as GridPrefs) : {};
  } catch {
    return {};
  }
}

export function writePrefs(storage: Storage | undefined, key: string, prefs: GridPrefs): void {
  try {
    storage?.setItem(`ccwis.grid.${key}`, JSON.stringify(prefs));
  } catch {
    // why: storage can be unavailable (private mode); the grid still works for this visit.
  }
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Labels whose values are short codes, dates or times: IDs, numbers, dates, months, times, phones, amounts. */
const COMPACT_LABEL =
  /\b(id|number|no|date|dob|birth|received|due|opened|closed|started|ended|start|end|month|period|time|updated|created|submitted|decided|phone|amount|hours|days|count|records)\b|#/i;

/**
 * Unified pass (U-GRID): whether a column's cells stay on one line. An explicit `nowrap` wins; the
 * first column (the record's ID), right-aligned (numeric) and action columns never wrap; otherwise a
 * label naming an ID, number, date or time keeps the value on one line.
 */
export function noWrap<T>(col: GridColumn<T>, index: number): boolean {
  if (col.nowrap !== undefined) return col.nowrap;
  if (index === 0 || col.align === 'end' || col.action) return true;
  return COMPACT_LABEL.test(col.label);
}

/** Unified pass (U-GRID): how many column filters have a value. */
export const activeFilterCount = (filters: Readonly<Record<string, string>>): number =>
  Object.values(filters).filter((v) => v.trim()).length;
