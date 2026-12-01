/** Synthetic AFCARS records for the derivation unit tests (excluded from the build). */
import { AFCARS_MAPPING } from '@ccwis/model';
import { evaluate } from '@ccwis/engine-rules';
import type { AfcarsEpisode } from '../../casework/casework.api.js';
import type { AfcarsChild, AfcarsContext } from './afcars-derive.js';

export const map: AfcarsContext['map'] = (element, code) => {
  const out = evaluate(AFCARS_MAPPING, { element, code }).outputs[0];
  return out ? { value: String(out['value']), fosterFamilyHome: String(out['fosterFamilyHome']) } : null;
};
export const ctx: AfcarsContext = {
  periodStart: '2026-04-01',
  periodEnd: '2026-09-30',
  map,
  tardyDays: 30,
  populationHours: 24,
  now: new Date('2026-10-10T12:00:00Z'),
  // The foster family home's household (Q38-1; increment 56): two complete caregivers.
  households: new Map([
    [
      'SYN-PRV',
      {
        providerId: 'SYN-PRV',
        kin: true,
        maritalStatus: 'married-couple',
        members: [1, 2].map((position) => ({
          caregiverPosition: position,
          birthDate: '1980-04-04',
          sex: position === 1 ? 'f' : 'm',
          races: ['white'],
          ethnicity: 'not-hispanic',
          tribalMembership: 'no',
          fromOn: '2015-01-01',
          toOn: null,
        })),
      },
    ],
  ]),
};
export const at = (d: string) => new Date(`${d}T15:00:00Z`);
export const episode = (over: Partial<AfcarsEpisode> = {}): AfcarsEpisode => ({
  removalId: 'SYN-E1',
  caseId: 'SYN-C1',
  childPersonId: 'SYN-P1',
  removedAt: at('2026-05-01'),
  recordedAt: at('2026-05-02'),
  reasons: ['neglect', 'parent-drug'],
  exitAt: null,
  exitRecordedAt: null,
  exitReason: null,
  placements: [
    {
      setting: 'foster-family-relative',
      providerId: 'SYN-PRV',
      startAt: at('2026-05-01'),
      endAt: null,
      location: 'in-state',
      jurisdiction: null,
    },
  ],
  livingArrangements: [],
  environmentAtRemoval: 'parent',
  traffickingBefore: 'no',
  traffickingBeforeReportedOn: null,
  traffickingInCare: 'no',
  traffickingInCareReportDates: [],
  exitTransferAgency: null,
  ...over,
});
export const child = (over: Partial<AfcarsChild> = {}): AfcarsChild => ({
  childPersonId: 'SYN-P1',
  recordNumber: 'SYN-R1',
  demographics: {
    id: 'SYN-P1',
    birthDate: '2019-03-03',
    birthDateEstimated: false,
    tribalAffiliation: null,
    deathDate: null,
    sex: 'f',
    races: ['white', 'asian'],
    ethnicity: 'not-hispanic',
  },
  episodes: [episode()],
  plans: [{ childPersonId: 'SYN-P1', primaryGoal: 'reunification', goalSetOn: '2026-05-20' }],
  iveDuringPeriod: true,
  parentFacts: {
    parents: [
      {
        id: 'SYN-P2',
        birthDate: '1988-02-02',
        birthDateEstimated: false,
        sex: 'm',
        races: [],
        ethnicity: null,
        tribalAffiliation: null,
        deathDate: null,
      },
      {
        id: 'SYN-P3',
        birthDate: '1990-04-04',
        birthDateEstimated: false,
        sex: 'f',
        races: [],
        ethnicity: null,
        tribalAffiliation: 'SYN Tribe A',
        deathDate: null,
      },
    ],
    rights: [],
    petitions: [],
  },
  wellbeing: {
    id: 'SYN-P1',
    health: [{ type: 'assessment', afcarsCondition: null, fromOn: '2026-05-10', toOn: null }],
    education: [{ enrollment: 'elementary', level: 'grade-2', iep: false, fromOn: '2025-09-01', toOn: null }],
    childIds: [],
    priorAdoption: 'no',
    priorAdoptionOn: null,
    priorAdoptionIntercountry: null,
    priorGuardianship: 'no',
    priorGuardianshipOn: null,
  },
  icwa: {
    childPersonId: 'SYN-P1',
    inquired: true,
    reasonToKnow: false,
    affiliations: [],
    tribesNamed: [],
    determination: null,
    noticeSent: false,
  },
  reviews: ['2026-03-01', '2026-08-01'],
  permanencyHearings: ['2026-09-01', '2026-10-05'],
  visits: [
    { on: '2026-05-15', inResidence: true },
    { on: '2026-06-15', inResidence: false },
  ],
  siblings: { total: 2, inCare: 1, together: 1 },
  ...over,
});
