import {
  definitionProblems,
  type FieldDefinition,
  type FormDefinition,
  type FormResponse,
  liveDecision,
  scoreForm,
  validateResponse,
} from '@ccwis/engine-forms';
import { type DecisionTable, evaluate } from '@ccwis/engine-rules';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  FAMILY_RISK,
  FAMILY_RISK_FINAL,
  FAMILY_RISK_LEVEL,
  FAMILY_RISK_POINTS,
  FAMILY_RISK_REASSESSMENT,
  FAMILY_RISK_REASSESSMENT_FINAL,
  FAMILY_RISK_REASSESSMENT_FOLLOW_UP,
  FAMILY_RISK_REASSESSMENT_LEVEL,
  FAMILY_RISK_REASSESSMENT_POINTS,
  DECISION_ANSWER_CHECKS,
} from './assessments-cjams.js';
import { PRODUCT_DEFAULTS } from './index.js';

/** Increment 211a and 211b: the risk instruments' scores, levels, overrides and decisions. Synthetic. */

const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const options = (t: string) => codes.get(t) ?? ['SYN-P1', 'SYN-P2'];
const field = (def: FormDefinition, key: string) =>
  def.sections.flatMap((s) => s.fields).find((f) => f.key === key)!;
const withTables = (def: FormDefinition, points: DecisionTable, level: DecisionTable) => ({
  ...def,
  scoring: { ...def.scoring!, resolved: { points, level } },
});
const live = (def: FormDefinition, key: string, table: DecisionTable, answers: FormResponse) => {
  const f: FieldDefinition = field(def, key);
  return liveDecision(def, { ...f, decision: { ...f.decision!, resolved: table } }, answers);
};

/** Answers that score nothing (synthetic). */
const RISK_NONE: FormResponse = {
  initiatedOn: '2026-11-04T09:00',
  currentReport: 'other',
  priorCps: 'no',
  priorCase: 'zero-to-three',
  childrenInvolved: 'zero-to-three',
  priorInjury: 'no',
  youngestAge: 'two-plus',
  childCharacteristics: ['none'],
  caregiverAssessment: ['none'],
  physicalCare: 'yes',
  caregiverCharacteristics: ['none'],
  mentalHealth: 'no',
  substance: 'no',
  secondarySubstance: 'none',
  historyAsChild: 'no',
  domesticViolence: 'no',
  housing: ['safe'],
  po1: 'no',
  po2: 'no',
  po3: 'no',
  po4: 'no',
  discretionary: 'no',
  criminalHistory: 'no',
};

describe('211a family risk assessment', () => {
  const scored = withTables(FAMILY_RISK, FAMILY_RISK_POINTS, FAMILY_RISK_LEVEL);
  const level = (neglect: number, abuse: number) =>
    evaluate(FAMILY_RISK_LEVEL, { neglect, abuse }).outputs[0]!['level'];
  const final = (answers: FormResponse) => live(scored, 'finalRiskLevel', FAMILY_RISK_FINAL, answers);

  it('is a five-step stepper with icons, Approval last, and the 16 index items', () => {
    expect(definitionProblems(FAMILY_RISK)).toEqual([]);
    expect(FAMILY_RISK.stepper).toBe(true);
    expect(FAMILY_RISK.sections.map((s) => s.label)).toEqual([
      'Family and Household Composition',
      'Neglect/Abuse Index',
      'Scoring and Overrides',
      'Supplemental Question',
      'Approval',
    ]);
    expect(FAMILY_RISK.sections.at(-1)!.approval).toBe(true);
    const index = FAMILY_RISK.sections[1]!.fields.map((f) => f.label.split('.')[0]);
    expect(index).toEqual(Array.from({ length: 16 }, (_, i) => String(i + 1)));
    expect(field(FAMILY_RISK, 'headOfHousehold').prefill).toBe('case.headOfHousehold');
    expect(field(FAMILY_RISK, 'caseId').prefill).toBe('case.number');
    expect(field(FAMILY_RISK, 'members').prefillRows).toBe('case.members');
  });

  it('accepts a complete response and asks for every index item and override', () => {
    expect(validateResponse(FAMILY_RISK, RISK_NONE, options)).toEqual([]);
    const missing = validateResponse(FAMILY_RISK, { initiatedOn: '2026-11-04T09:00' }, options).map(
      (e) => e.field,
    );
    expect(missing).toEqual(expect.arrayContaining(['currentReport', 'housing', 'po4', 'discretionary']));
    expect(validateResponse(FAMILY_RISK, { ...RISK_NONE, childCharacteristics: [] }, options)[0]?.field).toBe(
      'childCharacteristics',
    );
  });

  it('every placeholder weight is marked TO CONFIRM in the source (open question for the owner)', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./assessments-family-risk.ts', import.meta.url)),
      'utf8',
    );
    const marked = source.split('\n').filter((l) => /^\s+P\('.*\/\/ TO CONFIRM\s*$/.test(l));
    expect(marked.length).toBe(FAMILY_RISK_POINTS.rules.length - 1);
  });

  it('scores neglect and abuse separately with the placeholder weights', () => {
    expect(scoreForm(scored, RISK_NONE)).toMatchObject({ totals: { neglect: 0, abuse: 0 }, level: 'low' });
    const s = scoreForm(scored, {
      ...RISK_NONE,
      currentReport: 'both',
      physicalCare: 'no',
      caregiverCharacteristics: ['excessive-discipline', 'domineering'],
    })!;
    expect(s.items['currentReport']).toEqual({ neglect: 1, abuse: 1 });
    expect(s.totals).toEqual({ neglect: 2, abuse: 3 });
    expect(s.level).toBe('moderate');
  });

  it('the scored risk level table at every boundary (the higher scale wins)', () => {
    expect([level(0, 0), level(1, 1), level(2, 0), level(0, 2), level(4, 4)]).toEqual([
      'low',
      'low',
      'moderate',
      'moderate',
      'moderate',
    ]);
    expect([level(5, 0), level(8, 0), level(0, 5), level(0, 7)]).toEqual(['high', 'high', 'high', 'high']);
    expect([level(9, 0), level(0, 8), level(1, 9)]).toEqual(['very-high', 'very-high', 'very-high']);
  });

  it('any policy override makes it very high; a discretionary one raises it one level', () => {
    expect(final(RISK_NONE)).toBe('low');
    for (const po of ['po1', 'po2', 'po3', 'po4'])
      expect(final({ ...RISK_NONE, [po]: 'yes' })).toBe('very-high');
    const f = (scoredLevel: string, discretionary: boolean) =>
      evaluate(FAMILY_RISK_FINAL, { scored: scoredLevel, policy: false, discretionary }).outputs[0]!['level'];
    expect(['low', 'moderate', 'high', 'very-high'].map((l) => f(l, true))).toEqual([
      'moderate',
      'high',
      'very-high',
      'very-high',
    ]);
    expect(['low', 'moderate', 'high', 'very-high'].map((l) => f(l, false))).toEqual([
      'low',
      'moderate',
      'high',
      'very-high',
    ]);
    expect(final({ ...RISK_NONE, discretionary: 'yes' })).toBe('moderate');
  });

  it('the discretionary reason is shown and required only with the override', () => {
    const errors = validateResponse(FAMILY_RISK, { ...RISK_NONE, discretionary: 'yes' }, options);
    expect(errors.map((e) => e.field)).toEqual(['discretionaryReason']);
    expect(
      validateResponse(
        FAMILY_RISK,
        { ...RISK_NONE, discretionary: 'yes', discretionaryReason: 'SYN' },
        options,
      ),
    ).toEqual([]);
  });
});

/** Reassessment answers scoring 0 (synthetic). */
const RE_NONE: FormResponse = {
  initiatedOn: '2026-11-04T09:00',
  rr1: 'none',
  rr2: 'none',
  rr3: 'no',
  rr4: ['none'],
  rr5: 'no',
  rr6: 'no-history',
  rr7: 'none',
  rr8: 'no-history',
  rr9: 'yes',
  rr10Primary: 'demonstrated',
  rr10Secondary: 'none',
  po1: 'no',
  po2: 'no',
  po3: 'no',
  po4: 'no',
  discretionary: 'no',
  plannedAction: 'close',
};
const RE_MAX: FormResponse = {
  ...RE_NONE,
  rr1: 'two-plus',
  rr2: 'two-plus',
  rr3: 'yes',
  rr4: ['medically-fragile', 'developmental-disability', 'learning-disability', 'physical-disability'],
  rr5: 'yes',
  rr6: 'not-addressed',
  rr7: 'problems',
  rr8: 'not-addressed',
  rr9: 'no',
  rr10Primary: 'not-demonstrated',
  rr10Secondary: 'not-demonstrated',
};

describe('211b family risk reassessment', () => {
  const scored = withTables(
    FAMILY_RISK_REASSESSMENT,
    FAMILY_RISK_REASSESSMENT_POINTS,
    FAMILY_RISK_REASSESSMENT_LEVEL,
  );
  const final = (scoredLevel: string, discretionary = false, lower = false, policy = false) =>
    evaluate(FAMILY_RISK_REASSESSMENT_FINAL, { scored: scoredLevel, policy, discretionary, lower })
      .outputs[0]!;

  it('is one page with the ten risk items and validates a complete response', () => {
    expect(FAMILY_RISK_REASSESSMENT.stepper).toBeUndefined();
    expect(definitionProblems(FAMILY_RISK_REASSESSMENT)).toEqual([]);
    expect(validateResponse(FAMILY_RISK_REASSESSMENT, RE_NONE, options)).toEqual([]);
    expect(FAMILY_RISK_REASSESSMENT.scoring!.items.map((i) => i.key)).toEqual([
      'rr1',
      'rr2',
      'rr3',
      'rr4',
      'rr5',
      'rr6',
      'rr7',
      'rr8',
      'rr9',
      'rr10Primary',
      'rr10Secondary',
    ]);
  });

  it('scores each item as the video gives it (0 to 16)', () => {
    expect(scoreForm(scored, RE_NONE)).toMatchObject({ totals: { score: 0 }, level: 'low' });
    const s = scoreForm(scored, RE_MAX)!;
    expect(s.totals['score']).toBe(16);
    expect(s.items['rr1']).toEqual({ score: 2 });
    expect(s.items['rr4']).toEqual({ score: 4 });
    expect(
      scoreForm(scored, { ...RE_NONE, rr1: 'one', rr6: 'addressed', rr8: 'no-current' })!.totals['score'],
    ).toBe(1);
  });

  it('the score table at every boundary', () => {
    const level = (score: number) => evaluate(FAMILY_RISK_REASSESSMENT_LEVEL, { score }).outputs[0]!['level'];
    expect([0, 1, 2, 4, 5, 7, 8, 16].map(level)).toEqual([
      'low',
      'low',
      'moderate',
      'moderate',
      'high',
      'high',
      'very-high',
      'very-high',
    ]);
  });

  it('overrides: policy very high; discretionary one level up or down; the ends hold', () => {
    expect(final('low', false, false, true)).toEqual({ level: 'very-high', recommended: 'continue' });
    const levels = ['low', 'moderate', 'high', 'very-high'];
    expect(levels.map((l) => final(l, true)['level'])).toEqual([
      'moderate',
      'high',
      'very-high',
      'very-high',
    ]);
    expect(levels.map((l) => final(l, true, true)['level'])).toEqual(['low', 'low', 'moderate', 'high']);
    expect(levels.map((l) => final(l, false, true)['level'])).toEqual(levels);
  });

  it('recommended decision: low and moderate close, high and very high continue services', () => {
    expect(['low', 'moderate', 'high', 'very-high'].map((l) => final(l)['recommended'])).toEqual([
      'close',
      'close',
      'continue',
      'continue',
    ]);
    const live3 = (a: FormResponse) => live(scored, 'recommendedDecision', FAMILY_RISK_REASSESSMENT_FINAL, a);
    expect(live3(RE_NONE)).toBe('close');
    expect(live3(RE_MAX)).toBe('continue');
    expect(
      live(scored, 'finalRiskLevel', FAMILY_RISK_REASSESSMENT_FINAL, {
        ...RE_MAX,
        discretionary: 'yes',
        discretionaryDirection: 'lower',
      }),
    ).toBe('high');
  });

  it('the direction and reason are required with a discretionary override', () => {
    const errors = validateResponse(FAMILY_RISK_REASSESSMENT, { ...RE_NONE, discretionary: 'yes' }, options);
    expect(errors.map((e) => e.field)).toEqual(['discretionaryDirection', 'discretionaryReason']);
  });

  it('a planned Close raises the in-home safety assessment follow-up', () => {
    expect(live(scored, 'followUp', FAMILY_RISK_REASSESSMENT_FOLLOW_UP, RE_NONE)).toBe(
      'in-home-safety-assessment',
    );
    expect(
      live(scored, 'followUp', FAMILY_RISK_REASSESSMENT_FOLLOW_UP, { ...RE_NONE, plannedAction: 'continue' }),
    ).toBe('none');
  });

  it('the explanation is required when the planned action differs from the recommended decision', () => {
    const check = (recommendedDecision: string, plannedAction: string | null) =>
      evaluate(DECISION_ANSWER_CHECKS, {
        form: FAMILY_RISK_REASSESSMENT.key,
        recommendedDecision,
        plannedAction,
      }).outputs[0]!['requires'];
    expect(check('close', 'continue')).toBe('mismatchReason');
    expect(check('continue', 'close')).toBe('mismatchReason');
    expect(check('close', 'close')).toBe('');
    expect(check('continue', 'continue')).toBe('');
    expect(check('close', null)).toBe('');
    expect(
      evaluate(DECISION_ANSWER_CHECKS, {
        form: 'other.form',
        recommendedDecision: 'close',
        plannedAction: 'continue',
      }).outputs[0]!['requires'],
    ).toBe('');
  });
});
