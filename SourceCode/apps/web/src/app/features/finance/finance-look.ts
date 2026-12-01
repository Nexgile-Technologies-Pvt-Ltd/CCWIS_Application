import type { DonutSlice, KpiTile, PriorityAlert, RecentItem, Tone } from '@ccwis/design/angular';

/**
 * Increment 259 (look kit rollout, finance and eligibility; docs/design/look-kit.md): the pure
 * mapping from the rows a list page already loads to the kit's donut, alerts and recent items.
 * Counts and words only: no amount is summed or repeated here, so money stays exactly where and
 * how the page showed it before.
 */

/** A donut's slices from a list's status tiles (each row in one tile); empty tiles are left out. */
export function tileSlices<T>(rows: readonly T[], tiles: readonly KpiTile<T>[]): DonutSlice[] {
  return tiles
    .map((t) => ({ key: t.key, label: t.label, count: rows.filter(t.match).length, tone: t.tone ?? 'info' }))
    .filter((s) => s.count > 0);
}

/**
 * A donut's slices by a label of each row (e.g. the run type), largest first. The tone is one for
 * every slice, or each slice's from its first row (e.g. the status tone).
 */
export function slicesBy<T>(
  rows: readonly T[],
  label: (r: T) => string,
  tone: Tone | ((r: T) => Tone) = 'info',
): DonutSlice[] {
  const slices = new Map<string, { count: number; tone: Tone }>();
  for (const r of rows) {
    const s = slices.get(label(r));
    if (s) s.count += 1;
    else slices.set(label(r), { count: 1, tone: typeof tone === 'function' ? tone(r) : tone });
  }
  return [...slices]
    .map(([l, s]) => ({ key: l, label: l, count: s.count, tone: s.tone }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** "3 adjustments" / "1 adjustment". */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A priority alert only when something needs action (none when the count is zero). */
export function alertWhen(
  n: number,
  key: string,
  title: string,
  detail: (n: number) => string,
  where?: Pick<PriorityAlert, 'link' | 'fragment'>,
): PriorityAlert[] {
  return n > 0 ? [{ key, title, detail: detail(n), ...where }] : [];
}

/** One recent row: its key, the words shown, the date it is ordered by and a second line. */
export interface RecentDef<T> {
  readonly key: (r: T) => string;
  readonly title: (r: T) => string;
  readonly at: (r: T) => string | null | undefined;
  readonly detail: (r: T) => string;
  readonly link?: (r: T) => string | readonly unknown[] | undefined;
  readonly icon?: string;
}

/** The latest rows (by `at`, newest first; rows without a date are left out), at most `max`. */
export function recentOf<T>(rows: readonly T[], def: RecentDef<T>, max = 3): RecentItem[] {
  return rows
    .filter((r) => Boolean(def.at(r)))
    .sort((a, b) => String(def.at(b)).localeCompare(String(def.at(a))))
    .slice(0, max)
    .map((r) => ({
      key: def.key(r),
      title: def.title(r),
      detail: def.detail(r),
      ...(def.link?.(r) ? { link: def.link(r) } : {}),
      ...(def.icon ? { icon: def.icon } : {}),
    }));
}

/** Moves to a card on the page (a priority alert without a link): scrolls to it and focuses it. */
export function jumpTo(doc: Document, id: string): void {
  const el = doc.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: 'start' });
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus();
}
