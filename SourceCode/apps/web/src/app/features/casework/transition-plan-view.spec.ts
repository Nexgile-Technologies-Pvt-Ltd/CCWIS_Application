import { isIconName } from '@ccwis/design/menu';
import type { FormDefinition } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import type { TransitionPlanMenuItem, TransitionPlansView } from '../../core/api/transition-plan-types';
import { codeTablesOf, COPY_CONFIRMATION, menuGroups, pageForm } from './transition-plan-view';

/** The pages of `casework.transition-plan` v1 (the model's B14 labels and icons), a few fields each. */
const PAGES: [string, string, string][] = [
  ['summary', 'SUMMARY', 'topic'],
  ['education', 'EDUCATION', 'school'],
  ['employment', 'EMPLOYMENT', 'work'],
  ['transportation', 'TRANSPORTATION', 'directions_bus'],
  ['documentation', 'DOCUMENTATION', 'folder'],
  ['financial', 'FINANCIAL EMPOWERMENT', 'account_balance'],
  ['housing', 'SAFE & STABLE Housing', 'home'],
  ['community', 'Community, Culture & Social Life', 'groups'],
  ['self-care', 'SELF-CARE & HEALTH', 'medical_services'],
  ['connections', 'PERMANENT & SUPPORTIVE CONNECTIONS', 'people'],
  ['meeting', 'YTP MEETING', 'event'],
];
const form: FormDefinition = {
  key: 'casework.transition-plan',
  version: 1,
  sections: PAGES.map(([key, label, icon]) => ({
    key,
    label,
    icon,
    fields:
      key === 'summary'
        ? [
            { key: 'age', label: 'Age', type: 'text' },
            { key: 'pregnant', label: 'Pregnant?', type: 'radio', codeTable: 'ytp-yes-no-unsure' },
            { key: 'dreams', label: "YOUTH'S DREAMS/PASSIONS & GOALS", type: 'textarea' },
          ]
        : [
            {
              key: 'grid',
              label: 'Grid',
              type: 'grid',
              columns: [{ key: 'source', label: 'Source', type: 'select', codeTable: 'ytp-income-source' }],
            },
          ],
  })),
};
const GROUPS: Record<string, string> = {
  education: 'EDUCATION & EMPLOYMENT',
  employment: 'EDUCATION & EMPLOYMENT',
  community: 'WELL-BEING & CIVIC ENGAGEMENT',
  'self-care': 'WELL-BEING & CIVIC ENGAGEMENT',
};
const menu: TransitionPlanMenuItem[] = form.sections.map((s) => ({
  section: s.key,
  label: s.label,
  group: GROUPS[s.key] ?? '',
  icon: s.icon ?? '',
  savedMessage: `${s.label} saved`,
}));

/** Increment 240 (B14): the youth transition plan's left domain menu and pages. */
describe('the youth transition plan view', () => {
  it('the domain menu: eleven items with an icon, two headings, and done marks from data', () => {
    const groups = menuGroups(menu, ['education'], isIconName);
    const items = groups.flatMap((g) => g.items);
    expect(items).toHaveLength(11);
    expect(items.every((i) => isIconName(i.icon))).toBe(true);
    expect(groups.filter((g) => g.label).map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ['EDUCATION & EMPLOYMENT', ['education', 'employment']],
      ['WELL-BEING & CIVIC ENGAGEMENT', ['community', 'self-care']],
    ]);
    expect(items.find((i) => i.id === 'education')?.marks?.done).toBe(true);
    expect(items.find((i) => i.id === 'summary')?.marks?.done).toBe(false);
    // An agency icon the sprite lacks falls back to the list icon.
    expect(menuGroups([{ ...menu[0]!, icon: 'nope' }], [], isIconName)[0]!.items[0]!.icon).toBe('list');
  });

  it('a page shows its user fields; the automatic ones are shown read-only above it', () => {
    const view = {
      form,
      automatic: { summary: [{ field: 'age', sourceLabel: 'Automatic: age' }] },
    } as unknown as TransitionPlansView;
    const page = pageForm(view, 'summary')!;
    expect(page.sections).toHaveLength(1);
    expect(page.sections[0]!.fields.some((f) => f.key === 'age')).toBe(false);
    expect(page.sections[0]!.fields.some((f) => f.key === 'dreams')).toBe(true);
    expect(pageForm(view, 'nothing')).toBeNull();
    expect(codeTablesOf(form)).toEqual(['ytp-yes-no-unsure', 'ytp-income-source']);
  });

  it('the Copy Version confirmation is word for word', () => {
    expect(COPY_CONFIRMATION).toBe(
      'Are you sure you want to create a new copy of version to retrieve all the user input information from the source version and retrieve all current auto-populated information from the system ?',
    );
  });
});
