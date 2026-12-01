import { describe, expect, it } from 'vitest';
import { serviceCaseMenu } from './service-case-menu';
import { shownCaseTabs, type TabCase } from './service-case-tabs';
import type { ServiceCaseView } from '../../core/api/casework-types';

const keys = (c: TabCase) => shownCaseTabs(c, () => true).map(([k]) => k);
const base = { reportId: null, removals: [] as unknown[] };

/** Increment 239 (OOH-45): the Case plan tab follows Removal and placement, after a removal. */
describe('the Case plan tab', () => {
  it('shows where the case type lists Removal and placement, once a child is removed', () => {
    expect(keys({ ...base, tabs: ['removal', 'permanency'] })).not.toContain('case-plan');
    expect(keys({ ...base, tabs: ['removal', 'permanency'], removals: [{}] })).toContain('case-plan');
    expect(keys({ ...base, tabs: ['plan', 'signatures'], removals: [{}] })).not.toContain('case-plan');
    expect(keys({ ...base, removals: [{}] })).toContain('case-plan');
  });

  /** Demo validation, video 15 (OOH-37, B11): the social history of a removed child on any case type. */
  it('the Social history tab also shows once a child is removed from a case whose type lists Removal', () => {
    expect(keys({ ...base, tabs: ['removal', 'permanency'] })).not.toContain('social-history');
    expect(keys({ ...base, tabs: ['removal', 'permanency'], removals: [{}] })).toContain('social-history');
    expect(keys({ ...base, tabs: ['plan', 'signatures'], removals: [{}] })).not.toContain('social-history');
    // The ROH case types list it from the start, with or without a removal.
    expect(keys({ ...base, tabs: ['sdm', 'social-history'] })).toContain('social-history');
    // Without a configured list it stays opt-in until a removal.
    expect(keys({ ...base })).not.toContain('social-history');
    expect(keys({ ...base, removals: [{}] })).toContain('social-history');
  });

  it('sits under Court and permanency with an icon', () => {
    const c = {
      ...base,
      tabs: ['removal'],
      removals: [{}],
      members: [],
      timers: [],
    } as unknown as ServiceCaseView;
    const group = serviceCaseMenu(
      c,
      shownCaseTabs(c, () => true),
    ).find((g) => g.label === 'Court and permanency');
    expect(group?.items.find((i) => i.id === 'case-plan')).toMatchObject({
      label: 'Case plan',
      icon: 'topic',
    });
  });
});
