import type { FormDefinition } from '@ccwis/engine-forms';
import type { IconName, SectionMenuGroup, SectionMenuItem } from '@ccwis/design/menu';
import type { TransitionPlanMenuItem, TransitionPlansView } from '../../core/api/transition-plan-types';

/**
 * Increment 240 (B14): the youth transition plan's view helpers, framework-free so that the unit
 * test checks the menu (an icon on every item, the two headings, the done marks) and the pages.
 */

/** What a user field's info button says. */
export const USER_INPUT = 'User input: entered by the worker with the youth';

/** B14 "Copy Version" confirmation, word for word (NO / YES). */
export const COPY_CONFIRMATION =
  'Are you sure you want to create a new copy of version to retrieve all the user input information from the ' +
  'source version and retrieve all current auto-populated information from the system ?';

export const STATUS_TONE: Readonly<Record<string, 'neutral' | 'info' | 'success' | 'warning'>> = {
  draft: 'info',
  submitted: 'warning',
  returned: 'warning',
  approved: 'success',
  superseded: 'neutral',
};

export const EMPTY_TEXT: Readonly<Record<string, string>> = {
  empty: 'Nothing recorded yet.',
  'no-access': 'You do not have access to this information.',
};

/**
 * The left domain menu: consecutive pages under the same heading form one group (EDUCATION &
 * EMPLOYMENT, WELL-BEING & CIVIC ENGAGEMENT); a page without a heading is a group of its own
 * without one. Every item has an icon (the page's, else `list`) and a done mark when its required
 * answers are all given.
 */
export function menuGroups(
  menu: readonly TransitionPlanMenuItem[],
  done: readonly string[],
  isIcon: (name: unknown) => name is IconName,
): SectionMenuGroup[] {
  const groups: { label?: string; items: SectionMenuItem[] }[] = [];
  for (const m of menu) {
    const item: SectionMenuItem = {
      id: m.section,
      label: m.label,
      icon: isIcon(m.icon) ? m.icon : 'list',
      marks: { done: done.includes(m.section) },
    };
    const last = groups.at(-1);
    if (m.group && last?.label === m.group) last.items.push(item);
    else groups.push(m.group ? { label: m.group, items: [item] } : { items: [item] });
  }
  return groups;
}

/** A page's user fields as a one-section form (the automatic fields are shown read-only above it). */
export function pageForm(view: TransitionPlansView, section: string): FormDefinition | null {
  const s = view.form.sections.find((x) => x.key === section);
  if (!s) return null;
  const automatic = new Set((view.automatic[section] ?? []).map((a) => a.field));
  return { ...view.form, sections: [{ ...s, fields: s.fields.filter((f) => !automatic.has(f.key)) }] };
}

/** Every code table the form's fields and grid columns use. */
export function codeTablesOf(form: FormDefinition): string[] {
  const tables = form.sections
    .flatMap((s) => s.fields.flatMap((f) => [f, ...(f.columns ?? [])]))
    .map((f) => f.codeTable)
    .filter((t): t is string => Boolean(t));
  return [...new Set(tables)];
}
