import type { IconName } from './icon-names';
export { ICON_NAMES, type IconName, isIconName } from './icon-names';

/**
 * Increment 200 (product owner's standing rules, 2026-11-04): the model of a record's in-page
 * section menu (`ds-section-menu`). Framework-free so that pages build their menus in plain
 * functions and unit tests check them.
 */

/** Status marks of a section, only from data the page has already loaded. */
export interface SectionMarks {
  /** The section is complete (a tick). */
  readonly done?: boolean;
  /** Something the section requires is still missing (an exclamation mark). */
  readonly missing?: boolean;
  /** Work in the section is overdue (a dot). */
  readonly overdue?: boolean;
  /** How many records the section holds. */
  readonly count?: number;
  /** What the count counts, one and many, for its text alternative (["person", "people"]: "3 people"). */
  readonly countOf?: readonly [one: string, many: string];
  /**
   * UI refresh 2026-11: the section's work state, shown as a shape (filled tick, half circle,
   * hollow circle, red "!") plus a word. When left out it is worked out from `done`, `missing`,
   * `errorCount` and `count` (see `sectionState`).
   */
  readonly state?: SectionState;
  /** The section is mandatory (a red asterisk after its name). Implied by `missing`. */
  readonly required?: boolean;
  /** How many fields in the section have errors after a submit attempt. */
  readonly errorCount?: number;
}

/** UI refresh 2026-11: the work state of a section. */
export type SectionState = 'complete' | 'in-progress' | 'not-started' | 'error';

/** The words for each state (visible under the name and in the text alternative). */
export const SECTION_STATE_TEXT: Readonly<Record<SectionState, string>> = {
  complete: 'Complete',
  'in-progress': 'Pending',
  'not-started': 'Not started',
  error: 'Has errors',
};

/**
 * The state a section shows: the explicit `state`, else errors, done, missing required
 * information (pending), or an empty counted section (not started). A section with no marks has
 * no state: nothing is claimed that the page does not know.
 */
export function sectionState(m: SectionMarks | undefined): SectionState | null {
  if (!m) return null;
  if (m.state) return m.state;
  if ((m.errorCount ?? 0) > 0) return 'error';
  if (m.done) return 'complete';
  if (m.missing) return 'in-progress';
  if (m.count === 0) return 'not-started';
  return null;
}

/** The section is mandatory: marked so, or something it requires is missing. */
export function sectionRequired(m: SectionMarks | undefined): boolean {
  return !!(m?.required || m?.missing);
}

/** The state's word, with the error count ("2 errors"). */
export function sectionStateText(m: SectionMarks | undefined): string {
  const s = sectionState(m);
  if (!s) return '';
  if (s === 'error' && m?.errorCount) return `${m.errorCount} error${m.errorCount === 1 ? '' : 's'}`;
  return SECTION_STATE_TEXT[s];
}

/** Progress over the menu: sections complete out of those with a state, and required ones left. */
export function menuProgress(items: readonly SectionMenuItem[]): {
  readonly done: number;
  readonly total: number;
  readonly requiredLeft: number;
} {
  const tracked = items.filter((i) => sectionState(i.marks) !== null);
  return {
    done: tracked.filter((i) => sectionState(i.marks) === 'complete').length,
    total: tracked.length,
    requiredLeft: items.filter((i) => sectionRequired(i.marks) && sectionState(i.marks) !== 'complete')
      .length,
  };
}

/** One section. The icon is required: every menu item has one (standing rule 2026-11-04). */
export interface SectionMenuItem {
  /** The section's key (a tab key, or the id of the section heading a link moves to). */
  readonly id: string;
  /** The section's name: the item's accessible name, unchanged by marks. */
  readonly label: string;
  readonly icon: IconName;
  readonly marks?: SectionMarks;
}

/** A group of sections under a small heading; a group without a label has no heading. */
export interface SectionMenuGroup {
  readonly label?: string;
  readonly items: readonly SectionMenuItem[];
}

/** One section in one group without a heading (a short menu, or the intake's numbered steps). */
export function ungrouped(items: readonly SectionMenuItem[]): SectionMenuGroup[] {
  return [{ items }];
}

/**
 * Puts each item in its named group, in the order of `order`; items whose group is not named go
 * into `fallback`. Empty groups are left out. Items keep their order within a group.
 */
export function groupItems(
  items: readonly SectionMenuItem[],
  groupOf: (id: string) => string | undefined,
  order: readonly string[],
  fallback: string,
): SectionMenuGroup[] {
  return order
    .map((label) => ({
      label,
      items: items.filter((i) => (groupOf(i.id) ?? fallback) === label),
    }))
    .filter((g) => g.items.length > 0);
}

/** Every item of a menu, in menu order. */
export function menuItems(groups: readonly SectionMenuGroup[]): SectionMenuItem[] {
  return groups.flatMap((g) => g.items);
}

/** The text alternative of a section's marks, e.g. "Overdue. 3 people. Complete." ('' for none). */
export function marksText(m: SectionMarks | undefined): string {
  if (!m) return '';
  const parts = [
    m.overdue ? 'Overdue' : '',
    m.count === undefined ? '' : `${m.count} ${(m.countOf ?? ['item', 'items'])[m.count === 1 ? 0 : 1]}`,
    m.required && !m.missing ? 'Required' : '',
    m.missing && !m.done && !m.state && !m.errorCount ? 'Required information missing' : sectionStateText(m),
  ].filter(Boolean);
  return parts.length ? `${parts.join('. ')}.` : '';
}

/** Leaves out marks that say nothing (no count, no flags). */
export function hasMarks(m: SectionMarks | undefined): boolean {
  return marksText(m) !== '';
}
