import { validateResponse } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { DV_LETHALITY, LETHALITY_ITEMS } from './assessments-dv-lethality.js';
import { ASSESSMENT_FOLLOW_UP_DUE } from './assessments-follow-up-tasks.js';
import { synthetic } from './assessments-instruments-212.spec.js';
import { FACILITATED_MEETING_REFERRAL } from './assessments-meeting-referral.js';
import { PRODUCT_DEFAULTS } from './index.js';

/** Demo validation, video 9 (Assessments): the rule fixes found against the reference videos. */
const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const people = new Map([
  ['case.persons', ['SYN-P1', 'SYN-P2']],
  ['case.children', ['SYN-P2']],
  ['case.documents', []],
]);
const options = (t: string) => people.get(t) ?? codes.get(t) ?? [];
const ITEM_KEYS = LETHALITY_ITEMS.map(([k]) => k);
const unanswered = (answers: Record<string, unknown>) => {
  const out = { ...answers };
  for (const k of ITEM_KEYS) delete out[k];
  return out;
};
const missingItems = (answers: Record<string, unknown>) =>
  validateResponse(DV_LETHALITY, answers as never, options)
    .filter((e) => e.code === 'REQUIRED' && ITEM_KEYS.includes(e.field ?? ''))
    .map((e) => e.field);

describe('video 9 · B-8 lethality screen: a screen not given needs no item answers', () => {
  const given = synthetic(DV_LETHALITY);

  it('every item is required while the screen is given', () => {
    expect(missingItems(given)).toEqual([]);
    expect(missingItems(unanswered(given))).toEqual(ITEM_KEYS);
  });

  it('a victim who declined, or a screen the worker could not administer, waives the items', () => {
    expect(missingItems(unanswered({ ...given, declined: true }))).toEqual([]);
    expect(missingItems(unanswered({ ...given, notAdministered: true }))).toEqual([]);
  });
});

describe('video 9 · B-6 meeting referral: "Type of Facilitated Meeting*" needs at least one type', () => {
  const def = FACILITATED_MEETING_REFERRAL;
  const base = synthetic(def);
  const required = (answers: Record<string, unknown>) =>
    validateResponse(def, answers as never, options)
      .filter((e) => e.code === 'REQUIRED')
      .map((e) => [e.field, e.message]);

  it('refuses a referral with no meeting type, naming the group', () => {
    expect(def.version).toBe(2);
    expect(required(base)).toEqual([['mtFtdm', 'Please select at least one Type of Facilitated Meeting']]);
  });

  it('any one type will do; a Family Team Decision Meeting also needs its key decision point', () => {
    expect(required({ ...base, mtYtp: true })).toEqual([]);
    expect(required({ ...base, mtFtdm: true })).toEqual([
      ['kdEmergentSeparation', 'Please select the key decision point of the Family Team Decision Meeting'],
    ]);
    expect(required({ ...base, mtFtdm: true, kdPlacementChange: true })).toEqual([]);
  });
});

describe('video 9 · B-19 transportation plan: in place within five school days', () => {
  it('the follow-up raised by a "remain in the school of origin" determination is due in a calendar week', () => {
    expect(ASSESSMENT_FOLLOW_UP_DUE.version).toBe(2);
    const row = evaluate(ASSESSMENT_FOLLOW_UP_DUE, { followUp: 'transportation-plan-school-of-origin' });
    expect(row.outputs[0]?.['days']).toBe(7);
  });
});
