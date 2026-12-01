import {
  codeTables,
  decisionField,
  definitionProblems,
  type FormDefinition,
  type FormResponse,
  isVisible,
  liveDecision,
  validateResponse,
} from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import {
  ASSESSMENT_CATALOGUE,
  FAMILY_RISK,
  FAMILY_RISK_REASSESSMENT,
  registeredFormKey,
  SAFE_C_DECISION,
  SAFETY_IN_HOME,
  SAFETY_OUT_OF_HOME,
  SAFETY_OUT_OF_HOME_DECISION,
} from './assessments-cjams.js';
import { PRODUCT_DEFAULTS } from './index.js';

/** Increment 211c and 211d: the safety instruments' decisions, and the four forms' wiring. Synthetic. */

const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const people: Record<string, string[]> = {
  'case.children': ['SYN-C1', 'SYN-C2'],
  'case.persons': ['SYN-P1', 'SYN-C1', 'SYN-C2'],
  'case.documents': ['SYN-DOC-1'],
};
const options = (t: string) => people[t] ?? codes.get(t) ?? [];
const fieldOf = (def: FormDefinition, key: string) =>
  def.sections.flatMap((s) => s.fields).find((f) => f.key === key)!;
const decide = (def: FormDefinition, answers: FormResponse, table = SAFE_C_DECISION) => {
  const f = decisionField(def)!;
  return liveDecision(def, { ...f, decision: { ...f.decision!, resolved: table } }, answers);
};

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const ALL_NO = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no']));
const IN_HOME: FormResponse = {
  children: [{ child: 'SYN-C1' }],
  initiatedOn: '2026-11-04T09:00',
  completedOn: '2026-11-04T10:00',
  ...ALL_NO,
};
const yes = (n: number) => ({ [`d${n}`]: 'yes', [`d${n}Comment`]: 'SYN' });
const plan = (n: number) => ({
  plan: [
    {
      source: `d${n}`,
      specific: 'SYN',
      action: 'SYN',
      completeBy: '2026-11-30',
      responsible: 'SYN',
      reevaluateOn: '2026-11-30',
    },
  ],
});

describe('211c in-home safety assessment', () => {
  it('has the seven sections, the caregiver capacities and a comments box per group', () => {
    expect(definitionProblems(SAFETY_IN_HOME)).toEqual([]);
    expect(SAFETY_IN_HOME.sections.map((s) => s.label)).toEqual([
      'Safety Assessment for Every Child',
      'Section I: Other Children in Household',
      'Section II: Time-frame for Completion',
      'Section III: Factors Influencing Child Vulnerability',
      'Section IV: Danger Influences',
      'Section V: Protective Capacity',
      'Section VI: Safety Decision',
      'Section VII: Comments',
      'Sign-off',
    ]);
    const capacities = SAFETY_IN_HOME.sections.find((s) => s.key === 'capacities')!.fields;
    expect(capacities.filter((f) => f.type === 'checkbox')).toHaveLength(8);
    expect(capacities.filter((f) => f.type === 'textarea').map((f) => f.key)).toEqual([
      'pcChildComments',
      'pcCaregiverComments',
      'pcCommunityComments',
    ]);
    const timeframe = SAFETY_IN_HOME.sections.find((s) => s.key === 'timeframe')!.fields;
    expect(timeframe.filter((f) => f.type === 'checkbox')).toHaveLength(14);
    expect(fieldOf(SAFETY_IN_HOME, 'children').columns!.map((c) => c.label)).toEqual([
      'Child Name',
      'Age',
      'Person ID',
    ]);
    expect(validateResponse(SAFETY_IN_HOME, IN_HOME, options)).toEqual([]);
  });

  it('Safe only when every influence is No', () => {
    expect(decide(SAFETY_IN_HOME, IN_HOME)).toBe('safe');
    for (const n of [1, 16, 17, 18])
      expect(decide(SAFETY_IN_HOME, { ...IN_HOME, ...yes(n) })).not.toBe('safe');
  });

  it('Conditionally Safe for 1–16 only with the plan signed by all parties', () => {
    for (const n of [1, 16]) {
      const answers = { ...IN_HOME, ...yes(n), ...plan(n) };
      expect(decide(SAFETY_IN_HOME, answers)).toBe('unsafe');
      expect(decide(SAFETY_IN_HOME, { ...answers, signers: [{ name: 'SYN', refused: true }] })).toBe(
        'unsafe',
      );
      const signed = { ...answers, signers: [{ name: 'SYN', signature: PNG }] };
      expect(decide(SAFETY_IN_HOME, signed)).toBe('conditionally-safe-plan');
      expect(
        validateResponse(SAFETY_IN_HOME, { ...signed, safetyPlanDocument: 'SYN-DOC-1' }, options),
      ).toEqual([]);
    }
    expect(isVisible(fieldOf(SAFETY_IN_HOME, 'safetyPlanDocument'), { ...IN_HOME, ...yes(16) })).toBe(true);
    expect(isVisible(fieldOf(SAFETY_IN_HOME, 'safetyPlanDocument'), { ...IN_HOME, ...yes(17) })).toBe(false);
  });

  it('17–18: the multidisciplinary team meeting date is shown and makes it conditionally safe', () => {
    const mdt = fieldOf(SAFETY_IN_HOME, 'mdtMeetingOn');
    expect(isVisible(mdt, IN_HOME)).toBe(false);
    for (const n of [17, 18]) {
      expect(isVisible(mdt, { ...IN_HOME, ...yes(n) })).toBe(true);
      expect(decide(SAFETY_IN_HOME, { ...IN_HOME, ...yes(n) })).toBe('unsafe');
      expect(decide(SAFETY_IN_HOME, { ...IN_HOME, ...yes(n), mdtMeetingOn: '2026-11-03' })).toBe(
        'conditionally-safe-staffing',
      );
    }
  });

  it('a reason ticked makes the child unsafe; only Unsafe can be chosen', () => {
    for (const reason of ['unsafeNoPlan', 'outOfHomeUnsafe', 'caregiverNotAgreed', 'cannotAddress'])
      expect(decide(SAFETY_IN_HOME, { ...IN_HOME, [reason]: true })).toBe('unsafe');
    expect(decisionField(SAFETY_IN_HOME)!.decision!.manual).toEqual(['unsafe']);
  });

  it('a Yes on influence 11 suggests the domestic violence lethality screen', () => {
    const hint = fieldOf(SAFETY_IN_HOME, 'lethalitySuggestion');
    expect(isVisible(hint, IN_HOME)).toBe(false);
    expect(isVisible(hint, { ...IN_HOME, d11: 'yes' })).toBe(true);
  });
});

const ALL_YES = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i + 1}`, 'yes']));
const OUT: FormResponse = {
  children: [{ child: 'SYN-C1', resource: 'SYN resource home', address: '1 SYN Street' }],
  placementContext: 'current',
  signatureObtainedOn: '2026-11-04',
  completedOn: '2026-11-04T10:00',
  ...ALL_YES,
};

describe('211d out-of-home safety assessment', () => {
  const out = (answers: FormResponse) => decide(SAFETY_OUT_OF_HOME, answers, SAFETY_OUT_OF_HOME_DECISION);

  it('has 12 influences, the placement pre-filled from the child, and validates', () => {
    expect(definitionProblems(SAFETY_OUT_OF_HOME)).toEqual([]);
    const influences = SAFETY_OUT_OF_HOME.sections.find((s) => s.key === 'influences')!.fields;
    expect(influences.map((f) => f.key)).toEqual(Array.from({ length: 12 }, (_, i) => `s${i + 1}`));
    const columns = fieldOf(SAFETY_OUT_OF_HOME, 'children').columns!;
    expect(columns.map((c) => c.fillFrom?.attribute)).toEqual([undefined, 'placement', 'placementAddress']);
    expect(validateResponse(SAFETY_OUT_OF_HOME, OUT, options)).toEqual([]);
  });

  it('Safe when every influence is YES; any NO makes it Unsafe and asks the unsafe context', () => {
    expect(out(OUT)).toBe('safe');
    for (let n = 1; n <= 12; n++) expect(out({ ...OUT, [`s${n}`]: 'no' })).toBe('unsafe');
    const errors = validateResponse(SAFETY_OUT_OF_HOME, { ...OUT, s12: 'no' }, options);
    expect(errors.map((e) => e.field)).toEqual(['unsafeContext']);
    expect(
      validateResponse(
        SAFETY_OUT_OF_HOME,
        { ...OUT, s12: 'no', unsafeContext: 'whereabouts-unknown' },
        options,
      ),
    ).toEqual([]);
    expect(isVisible(fieldOf(SAFETY_OUT_OF_HOME, 'unsafeContext'), OUT)).toBe(false);
  });
});

describe('211 wiring: registry, catalogue, defaults', () => {
  const cat = (template: string) => evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0]!;

  it('the templates use the rebuilt forms; the earlier forms still ship for their instances', () => {
    expect(registeredFormKey('mfira')).toBe(FAMILY_RISK.key);
    expect(registeredFormKey('md-family-risk-reassessment')).toBe(FAMILY_RISK_REASSESSMENT.key);
    expect(registeredFormKey('safe-c')).toBe(SAFETY_IN_HOME.key);
    expect(registeredFormKey('safe-c-ohp')).toBe(SAFETY_OUT_OF_HOME.key);
    const shipped = PRODUCT_DEFAULTS.forms.map((f) => f.key);
    for (const key of [
      'cps-ir.mfira',
      'cps-ir.safe-c',
      'cps-ir.safe-c-ohp',
      FAMILY_RISK.key,
      SAFETY_OUT_OF_HOME.key,
    ])
      expect(shipped).toContain(key);
    expect(cat('mfira')).toMatchObject({ result: 'mfira', category: 'risk', reviewedDate: true });
    expect(cat('md-family-risk-reassessment')).toMatchObject({ result: 'decision' });
    expect(cat('safe-c')).toMatchObject({ result: 'safe-c', category: 'safety', perChild: true });
    expect(cat('safe-c-ohp')).toMatchObject({ result: 'decision', category: 'safety', perChild: true });
    expect(cat('risk-assessment-legacy')).toMatchObject({ legacy: true });
  });

  it('every code table and decision table the four forms name ships with the defaults', () => {
    const tables = new Set(PRODUCT_DEFAULTS.codeTables.map((t) => t.key));
    const rules = new Set(PRODUCT_DEFAULTS.rules.map((r) => r.key));
    for (const def of [FAMILY_RISK, FAMILY_RISK_REASSESSMENT, SAFETY_IN_HOME, SAFETY_OUT_OF_HOME]) {
      for (const t of codeTables(def)) expect(tables.has(t), `${def.key}: ${t}`).toBe(true);
      for (const f of def.sections.flatMap((s) => s.fields))
        if (f.decision) expect(rules.has(f.decision.table), `${def.key}: ${f.decision.table}`).toBe(true);
      if (def.scoring) {
        expect(rules.has(def.scoring.points)).toBe(true);
        expect(rules.has(def.scoring.level)).toBe(true);
      }
    }
    expect(rules.has('assessment.decision-answer-checks')).toBe(true);
  });
});
