import { describe, expect, it } from 'vitest';
import type { PersonProfile, ProfileSection } from '../../../core/api/person-types';
import { menuItems } from '@ccwis/design/menu';
import { PROFILE_SECTIONS, profileMenu } from '../profile-menu';
import { hospitalizationCount, hospitalizationRows } from './hospitalization-rows';

/** Increment 230 (OOH-D-46): the Health › Hospitalization grid rows and the menu mark. Synthetic data. */
const section = (items: Record<string, unknown>[], restricted = false) =>
  ({ restricted, items }) as unknown as ProfileSection;
const structured = {
  id: 'SYN-h1',
  version: 0,
  type: 'hospitalization',
  description: 'Hospitalization at SYN General Hospital',
  fromOn: '2026-09-02',
  toOn: null,
  provider: 'SYN General Hospital',
  details: {
    hospitalization: {
      erVisitOn: '2026-09-02',
      admittedOn: '2026-09-03',
      hospitalName: 'SYN General Hospital',
      hospitalizationType: 'medical',
      overstay: 'no',
    },
  },
};
const legacy = {
  id: 'SYN-h2',
  version: 0,
  type: 'hospitalization',
  description: 'Hospital stay while in care',
  fromOn: '2026-10-01',
  toOn: '2026-10-04',
  provider: null,
  details: {},
};
const other = { id: 'SYN-h3', version: 0, type: 'medication', description: 'SYN inhaler', details: {} };

describe('Health › Hospitalization rows (increment 230)', () => {
  it('lists hospitalization records only, the latest stay first, with the structured columns', () => {
    const rows = hospitalizationRows(section([structured, other, legacy]));
    expect(rows.map((r) => r.id)).toEqual(['SYN-h2', 'SYN-h1']);
    expect(rows[1]).toMatchObject({
      erVisitOn: '2026-09-02',
      admittedOn: '2026-09-03',
      hospitalName: 'SYN General Hospital',
      hospitalizationType: 'medical',
      overstay: 'no',
      dischargedOn: null,
    });
  });

  it('shows a record from before 230 by its period and description', () => {
    const [row] = hospitalizationRows(section([legacy]));
    expect(row).toMatchObject({
      erVisitOn: null,
      admittedOn: '2026-10-01',
      hospitalName: 'Hospital stay while in care',
      overstay: null,
      dischargedOn: '2026-10-04',
      details: null,
    });
  });

  it('has no rows and no mark when the viewer may not see health records', () => {
    expect(hospitalizationRows(section([], true))).toEqual([]);
    expect(hospitalizationRows(undefined)).toEqual([]);
    const hidden = { relationships: [], sections: { health: section([], true) } } as unknown as PersonProfile;
    expect(hospitalizationCount(hidden)).toBeNull();
    const mark = menuItems(profileMenu(PROFILE_SECTIONS, hidden)).find((i) => i.id === 'hospitalization');
    expect(mark?.marks).toBeUndefined();
  });

  it('is one registry entry in the Health group, with an icon and a count mark', () => {
    const p = {
      relationships: [],
      sections: { health: section([structured, legacy, other]) },
    } as unknown as PersonProfile;
    const health = profileMenu(PROFILE_SECTIONS, p).find((g) => g.label === 'Health')!;
    expect(health.items.map((i) => i.id)).toEqual(['health', 'hospitalization']);
    const item = health.items[1]!;
    expect(item).toMatchObject({ label: 'Hospitalization', icon: 'local_hospital' });
    expect(item.marks).toEqual({ count: 2, countOf: ['hospitalization', 'hospitalizations'] });
  });
});
