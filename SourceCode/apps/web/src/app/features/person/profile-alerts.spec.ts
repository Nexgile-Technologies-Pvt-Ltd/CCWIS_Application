import { describe, expect, it } from 'vitest';
import type { FieldRule, PersonProfile, ProfileRules } from '../../core/api/person-types';
import { missingIdentity, profileAlerts } from './profile-alerts';
import { personEvents, outOfHomeEvents } from './profile-timeline';
import type { ProfileSectionEntry } from './profile-menu';
import { personIdOf } from '../../shared/person-id';

const today = new Date('2026-11-04T12:00:00');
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
    primaryLanguage: 'spanish',
    interpreterNeeded: false,
    races: ['white'],
    ethnicity: 'not-hispanic',
    tribalAffiliation: null,
    deathDate: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    canSeeSensitive: true,
    relationships: [],
    sections: {},
    ...over,
  }) as unknown as PersonProfile;

const rule = (required: boolean): FieldRule => ({ required, enabled: true, shown: true });
/** Adults need nothing of these; children need all four (an agency's rules, synthetic). */
const rules = {
  thresholds: { infantUnderMonths: 12, adultFromYears: 18, senEligibleUnderDays: 65 },
  rules: {
    update: {
      infant: {},
      child: { birthDate: rule(true), sex: rule(true), races: rule(true), ethnicity: rule(true) },
      adult: { birthDate: rule(false), sex: rule(false), races: rule(false), ethnicity: rule(false) },
      unknown: { birthDate: rule(true), sex: rule(true), races: rule(true), ethnicity: rule(true) },
    },
    add: {},
  },
} as unknown as ProfileRules;

describe('person profile alerts (increment 214)', () => {
  it('lists the required identity answers that are missing, by the age group rules', () => {
    expect(missingIdentity(person(), rules, today)).toEqual([]);
    expect(missingIdentity(person({ sex: null, races: [], ethnicity: '' }), rules, today)).toEqual([
      'Gender',
      'Race',
      'Ethnicity',
    ]);
    // No date of birth: the "unknown" age group, where all four are required.
    expect(missingIdentity(person({ birthDate: null }), rules, today)).toEqual(['Date of birth']);
    // An adult under these rules owes none of them.
    expect(missingIdentity(person({ birthDate: '1980-01-01', sex: null }), rules, today)).toEqual([]);
    // Rules not loaded yet: all four count.
    expect(missingIdentity(person({ sex: null }), null, today)).toEqual(['Gender']);
  });

  it('puts warnings before notes and adds what the sections report', () => {
    const health: ProfileSectionEntry = {
      id: 'exam',
      label: 'Examination',
      group: 'Health',
      icon: 'medical_services',
      load: () => Promise.resolve(class {}),
      alerts: () => [{ key: 'exam-overdue', tone: 'error', title: 'Annual exam overdue' }],
    };
    const keys = profileAlerts(
      person({ interpreterNeeded: true, sex: null }),
      rules,
      today,
      [health],
      (c) => `lang:${c}`,
    ).map((a) => a.key);
    expect(keys).toEqual(['exam-overdue', 'missing-identity', 'interpreter']);
    const interpreter = profileAlerts(
      person({ interpreterNeeded: true }),
      rules,
      today,
      [],
      (c) => `lang:${c}`,
    );
    expect(interpreter[0]).toMatchObject({ title: 'Interpreter needed', detail: 'lang:spanish' });
  });

  it('a read-only record is not asked for missing answers', () => {
    const keys = profileAlerts(person({ sealed: true, sex: null }), rules, today, [], (c) => c).map(
      (a) => a.key,
    );
    expect(keys).toEqual(['sealed']);
  });

  it('shows no alerts for a complete, ordinary profile', () => {
    expect(profileAlerts(person(), rules, today, [], (c) => c)).toEqual([]);
  });
});

describe('person profile timeline and Person ID (increment 214)', () => {
  it('the Person ID is the sequence number; the text number only when there is none', () => {
    expect(personIdOf({ personNumberSeq: 101, personNumber: 'P-26-00001' })).toBe('101');
    expect(personIdOf({ personNumber: 'P-26-00001' })).toBe('P-26-00001');
    expect(personIdOf({ personNumberSeq: null, personNumber: null })).toBe('');
  });

  it('the person events carry the Person ID; removals, exits and placements come from the history', () => {
    expect(personEvents(person())[0]).toMatchObject({
      title: 'Person record created',
      detail: 'Person ID 101',
    });
    const events = outOfHomeEvents(
      {
        removals: [
          {
            id: 'r1',
            caseId: 'c1',
            caseNumber: 'SC-1',
            episodeNo: 1,
            status: 'closed',
            manner: 'court-ordered',
            reasons: [],
            removedAt: '2026-01-05',
            exitAt: '2026-06-01',
            exitReason: 'reunification',
          },
        ],
        placements: [
          {
            id: 'pl1',
            caseId: 'c1',
            caseNumber: 'SC-1',
            setting: 'foster-family',
            providerName: 'SYN Provider',
            status: 'ended',
            startAt: '2026-01-06',
            endAt: '2026-06-01',
          },
        ],
      } as never,
      (t, k) => `${t}:${k}`,
    );
    expect(events.map((e) => [e.title, e.at, e.detail])).toEqual([
      ['Removal', '2026-01-05', 'Case SC-1'],
      ['Exited care', '2026-06-01', 'discharge-reason:reunification'],
      ['Placement', '2026-01-06', 'SYN Provider · Case SC-1'],
    ]);
    expect(outOfHomeEvents(null, (t) => t)).toEqual([]);
  });
});
