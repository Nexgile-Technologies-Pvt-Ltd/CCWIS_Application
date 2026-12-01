import { describe, expect, it } from 'vitest';
import { isIconName, menuItems } from '@ccwis/design/menu';
import type { PersonProfile } from '../../core/api/person-types';
import {
  countMark,
  healthEvents,
  PROFILE_GROUPS,
  PROFILE_SECTIONS,
  type ProfileSectionEntry,
  profileMenu,
  sectionAlerts,
  sectionEvents,
  shownSections,
} from './profile-menu';

const person = (over: Partial<PersonProfile> = {}): PersonProfile =>
  ({
    id: 'SYN-p1',
    version: 1,
    personNumber: 'P-26-00001',
    personNumberSeq: 101,
    givenName: 'Avery',
    familyName: 'Synthetic',
    birthDate: '2015-04-01',
    birthDateEstimated: false,
    sex: 'female',
    primaryLanguage: 'english',
    interpreterNeeded: false,
    races: ['white'],
    ethnicity: 'not-hispanic',
    tribalAffiliation: null,
    deathDate: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    canSeeSensitive: true,
    relationships: [],
    sections: {
      addresses: { restricted: false, items: [{ id: 'a1', version: 0 }] },
      phones: { restricted: false, items: [{ id: 'c1', version: 0 }] },
      emails: { restricted: false, items: [] },
      health: {
        restricted: false,
        items: [
          { id: 'h1', version: 0, type: 'hospitalization', description: 'Asthma', fromOn: '2026-03-02' },
          { id: 'h2', version: 0, type: 'assessment', description: 'Annual exam', fromOn: '2026-05-10' },
          { id: 'h3', version: 0, type: 'medication', description: 'Inhaler', fromOn: '2026-03-03' },
        ],
      },
      income: { restricted: true, items: [] },
    },
    ...over,
  }) as unknown as PersonProfile;

const all = { person: null, can: () => true };

describe('person profile menu registry (increment 214)', () => {
  it('every section has a unique id, a sprite icon, a known group and a loader', () => {
    const ids = PROFILE_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of PROFILE_SECTIONS) {
      expect(isIconName(s.icon), s.id).toBe(true);
      expect(PROFILE_GROUPS).toContain(s.group);
      expect(typeof s.load).toBe('function');
    }
  });

  it('keeps the section names the live walks use', () => {
    const labels = PROFILE_SECTIONS.map((s) => s.label);
    for (const name of [
      'Profile',
      'Address',
      'Living arrangement',
      'Contact info',
      'Health',
      'Relationships',
    ])
      expect(labels).toContain(name);
  });

  it('groups the menu in the owner order and leaves empty groups out', () => {
    const menu = profileMenu(PROFILE_SECTIONS, null);
    expect(menu.map((g) => g.label)).toEqual([...PROFILE_GROUPS]);
    expect(menu[0]!.items.map((i) => i.id)).toEqual(['overview', 'relationships', 'merges']);
    const onlyHealth = profileMenu(
      PROFILE_SECTIONS.filter((s) => s.group === 'Health'),
      null,
    );
    expect(onlyHealth.map((g) => g.label)).toEqual(['Health']);
  });

  it('a new section is one entry: it appears in its group, after the existing ones', () => {
    const extra: ProfileSectionEntry = {
      id: 'immunization',
      label: 'Immunization',
      group: 'Health',
      icon: 'medical_services',
      load: () => Promise.resolve(class {}),
      marks: () => ({ overdue: true }),
      alerts: () => [{ key: 'imm', tone: 'warning', title: 'Immunizations overdue' }],
      timeline: () => [{ at: '2026-06-01', title: 'Vaccine', detail: '', icon: 'event', tone: 'info' }],
    };
    const entries = [...PROFILE_SECTIONS, extra];
    const health = profileMenu(entries, person()).find((g) => g.label === 'Health')!;
    expect(health.items.map((i) => i.id)).toEqual(['health', 'hospitalization', 'immunization']);
    expect(health.items[2]!.marks).toEqual({ overdue: true });
    expect(sectionAlerts(entries, person()).map((a) => a.key)).toEqual(['imm']);
    expect(sectionEvents(entries, person()).map((e) => e.title)).toContain('Vaccine');
  });

  it('shows 18-21 only with extended care, and foster care history only to IV-E staff', () => {
    const ids = (c: Parameters<typeof shownSections>[1]) =>
      shownSections(PROFILE_SECTIONS, c).map((s) => s.id);
    expect(ids(all)).not.toContain('extended');
    expect(ids(all)).toContain('foster-care');
    const youth = person({ extendedCare: { fromAge: 18, toAge: 21, conditions: [], anyMet: false } });
    expect(ids({ person: youth, can: () => false })).toContain('extended');
    expect(ids({ person: youth, can: () => false })).not.toContain('foster-care');
    expect(menuItems(profileMenu(shownSections(PROFILE_SECTIONS, all), null))).toHaveLength(
      PROFILE_SECTIONS.length - 1,
    );
  });

  it('marks count real data only; a section the server withheld has no mark', () => {
    const p = person();
    const items = menuItems(profileMenu(PROFILE_SECTIONS, p));
    const mark = (id: string) => items.find((i) => i.id === id)?.marks;
    expect(mark('address')).toEqual({ count: 1, countOf: ['address', 'addresses'] });
    expect(mark('contact')?.count).toBe(1);
    expect(mark('finance')).toBeUndefined();
    expect(countMark(p, ['missing'], ['x', 'xs'])).toBeUndefined();
  });

  it('the health section adds hospitalisations and exams to the timeline, not other records', () => {
    expect(healthEvents(person()).map((e) => [e.title, e.at])).toEqual([
      ['Hospitalization', '2026-03-02'],
      ['Health exam', '2026-05-10'],
    ]);
    const hidden = person({ sections: { health: { restricted: true, items: [] } } });
    expect(healthEvents(hidden)).toEqual([]);
  });
});

describe('person profile section order (increment 248, B3)', () => {
  /** The reference order of the profile sections, as the part B notes list them. */
  const B3 = [
    'Profile',
    'Address',
    'Living Arrangement',
    'Contact Info',
    'Health',
    'Education',
    'Employment',
    '18-21',
    'Military',
    'Finance',
    'Life Skills',
    'NYTD',
  ];
  const youth = person({ extendedCare: { fromAge: 18, toAge: 21, conditions: [], anyMet: false } });
  const menuLabels = (p: PersonProfile) =>
    menuItems(profileMenu(shownSections(PROFILE_SECTIONS, { person: p, can: () => true }), p)).map(
      (i) => i.label,
    );

  it('every B3 section exists and the menu shows them in the B3 order', () => {
    const labels = menuLabels(youth);
    const lower = labels.map((l) => l.toLowerCase());
    const at = B3.map((b) => lower.indexOf(b.toLowerCase()));
    expect(
      at.every((i) => i >= 0),
      JSON.stringify(labels),
    ).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('only sections that exist are shown: 18-21 only for a youth with extended care', () => {
    expect(menuLabels(person())).not.toContain('18-21');
    expect(menuLabels(youth)).toContain('18-21');
    expect(PROFILE_SECTIONS.find((s) => s.id === 'extended')?.group).toBe('Education and work');
  });
});
