import { describe, expect, it } from 'vitest';
import type { PersonProfile, ProfileRules } from '../../core/api/person-types';
import { profileMarks, profileMissing } from './profile-complete';

const req = { required: true, enabled: true, shown: true };
const open = { required: false, enabled: true, shown: true };
const group = (young: boolean) => ({
  sex: req,
  races: req,
  ethnicity: req,
  birthDate: req,
  workerSafety: req,
  priorAdoption: young ? req : open,
  priorGuardianship: young ? req : open,
  icwaInquiry: young ? req : open,
  icwaUnderDefinition: young ? req : open,
  maritalStatus: young ? open : req,
});
const byAge = { infant: group(true), child: group(true), adult: group(false), unknown: group(false) };
const RULES: ProfileRules = {
  thresholds: { infantUnderMonths: 12, adultFromYears: 18 },
  rules: { add: byAge, update: byAge },
  followUps: { icwaTribeName: { parent: 'icwaUnderDefinition', parentValue: 'yes', required: true } },
};
const TODAY = new Date('2026-11-13T12:00:00');
const answers = ['danger-to-self', 'mentally-impaired', 'danger-to-worker', 'mental-illness-signs'].map(
  (question) => ({ id: question, version: 0, question, answer: 'no', toOn: null }),
);

const child = (over: Record<string, unknown> = {}): PersonProfile =>
  ({
    id: 'SYN-p1',
    version: 1,
    givenName: 'Avery',
    familyName: 'Synthetic',
    birthDate: '2015-04-01',
    sex: 'female',
    races: ['white'],
    ethnicity: 'not-hispanic',
    priorAdoption: 'no',
    priorGuardianship: 'no',
    icwaInquiry: 'no',
    icwaUnderDefinition: 'no',
    relationships: [],
    sections: { safety: { restricted: false, items: answers } },
    ...over,
  }) as unknown as PersonProfile;

describe('CW-ASMT-002: the Profile section tick', () => {
  it('ticks a profile whose required questions are answered for its age', () => {
    expect(profileMissing(child(), RULES, TODAY)).toEqual([]);
    expect(profileMarks(child(), RULES, TODAY)).toEqual({ done: true, required: true });
  });

  it('names what is still missing, with the follow-ups and the worker-safety answers', () => {
    const p = child({
      races: [],
      icwaUnderDefinition: 'yes',
      sections: { safety: { restricted: false, items: answers.slice(1) } },
    });
    expect(profileMissing(p, RULES, TODAY)).toEqual([
      'races',
      'icwaTribeName',
      'workerSafety.danger-to-self',
    ]);
    expect(profileMarks(p, RULES, TODAY)).toEqual({ missing: true });
  });

  it('uses the adult rules for an adult (marital status, not the child questions)', () => {
    const adult = child({ birthDate: '1990-01-01', priorAdoption: null, icwaInquiry: null });
    expect(profileMissing(adult, RULES, TODAY)).toEqual(['maritalStatus']);
  });

  it('shows no mark until the rules are loaded; withheld safety answers do not count against it', () => {
    expect(profileMarks(child(), null, TODAY)).toBeUndefined();
    const hidden = child({ sections: { safety: { restricted: true, items: [] } } });
    expect(profileMissing(hidden, RULES, TODAY)).toEqual([]);
  });
});
