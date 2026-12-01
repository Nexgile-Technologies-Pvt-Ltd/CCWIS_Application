import type { StripItem, Tone } from '@ccwis/design/angular';

/** One figure of a list page's KPI strip: the rows that match `when`. */
export interface Tally<T> {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly when: (row: T) => boolean;
  /** The tone when the count is not zero (neutral when it is). Default neutral. */
  readonly tone?: Tone;
  readonly hint?: string;
}

/**
 * Increment 196 (docs/design/ux-redesign-2026-11.md §4): the KPI strip above a list, counted from
 * the rows the page already shows. The first figure is the total.
 */
export function tally<T>(
  rows: readonly T[],
  total: { label: string; icon: string },
  defs: readonly Tally<T>[],
): StripItem[] {
  return [
    { key: 'total', label: total.label, value: rows.length, tone: 'neutral', icon: total.icon },
    ...defs.map((d) => {
      const n = rows.filter(d.when).length;
      return {
        key: d.key,
        label: d.label,
        value: n,
        tone: n ? (d.tone ?? 'neutral') : ('neutral' as Tone),
        icon: d.icon,
        hint: d.hint,
      };
    }),
  ];
}
