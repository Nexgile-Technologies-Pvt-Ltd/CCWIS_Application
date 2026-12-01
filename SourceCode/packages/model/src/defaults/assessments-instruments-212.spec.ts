import {
  definitionProblems,
  type FieldDefinition,
  type FormDefinition,
  type FormResponse,
  formFields,
  liveDecision,
  ratingSummary,
  scoreForm,
  validateResponse,
} from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { ASSESSMENT_CATALOGUE, registeredFormKey } from './assessments-cjams.js';
import { CANS_F } from './assessments-cans-f.js';
import { CANS_OHP, CANS_QI_RULE } from './assessments-cans-ohp.js';
import {
  DV_LETHALITY,
  DV_LETHALITY_LEVEL,
  DV_LETHALITY_POINTS,
  DV_LETHALITY_RESULT,
} from './assessments-dv-lethality.js';
import { PRODUCT_DEFAULTS } from './index.js';

const FORMS = [CANS_OHP, CANS_F, DV_LETHALITY];
const cat = (template: string) => evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0]!;
const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const people = new Map([
  ['case.persons', ['SYN-P1', 'SYN-P2']],
  ['case.children', ['SYN-P2']],
  ['case.documents', []],
]);
const options = (t: string) => people.get(t) ?? codes.get(t) ?? [];
const fields = (def: FormDefinition) => def.sections.flatMap((s) => s.fields);
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** A synthetic value for a field: ratings 0, the first option, a date, text. */
function value(f: FieldDefinition): FormResponse[string] {
  if (f.type === 'rating') return f.default ?? 0;
  if (f.optionsFrom) return options(f.optionsFrom)[0] ?? null;
  if (f.codeTable) return options(f.codeTable)[0] ?? null;
  if (f.type === 'date') return '2026-11-04';
  if (f.type === 'datetime') return '2026-11-04T10:00';
  if (f.type === 'signature') return PNG;
  if (f.type === 'checkbox') return false;
  if (f.type === 'phone') return '555-0100';
  if (f.type === 'currency' || f.type === 'number') return 0;
  return 'SYN answer';
}
const filled = (list: readonly FieldDefinition[]): Record<string, FormResponse[string]> =>
  Object.fromEntries(
    list
      .filter((f) => !['guidance', 'decision', 'grid'].includes(f.type) && !f.readOnly && !f.fillFrom)
      .map((f) => [f.key, value(f)]),
  );

/** A complete synthetic response: one entry per per-person section, one row per required grid. */
export function synthetic(def: FormDefinition): Record<string, FormResponse[string]> {
  const out: Record<string, FormResponse[string]> = {};
  for (const s of def.sections) {
    if (s.repeat) {
      out[s.key] = [{ person: options(s.repeat.persons)[0] ?? null, ...filled(s.fields) }] as never;
      continue;
    }
    Object.assign(out, filled(s.fields));
    for (const g of s.fields.filter((f) => f.type === 'grid' && f.minRows))
      out[g.key] = [filled(g.columns ?? [])] as never;
  }
  return out;
}

describe('increment 212 instruments: CANS out-of-home, CANS-F and the lethality screen', () => {
  it('are sound stepper forms with unique keys, registered and switched on with their gating', () => {
    for (const def of FORMS) {
      expect(definitionProblems(def), def.key).toEqual([]);
      const keys = def.sections.flatMap((s) => (s.repeat ? [s.key] : s.fields.map((f) => f.key)));
      expect(new Set(keys).size, def.key).toBe(keys.length);
      for (const s of def.sections.filter((x) => x.repeat)) {
        const inner = s.fields.map((f) => f.key);
        expect(new Set(inner).size, s.key).toBe(inner.length);
      }
      expect(validateResponse(def, synthetic(def), options), def.key).toEqual([]);
    }
    expect(registeredFormKey('cans-ohp')).toBe('cans.out-of-home');
    expect(cat('cans-ohp')).toMatchObject({ enabled: true, result: 'cans', programAreas: 'out-of-home' });
    expect(cat('cans-ohp')['reassessEveryMonths']).toBe(6);
    expect(cat('cans-f')).toMatchObject({ enabled: true, result: 'cans', form: 'cans.family' });
    expect(String(cat('cans-f')['programAreas'])).toContain('in-home-services');
    expect(cat('lap')).toMatchObject({ enabled: true, result: 'dv-lethality', programAreas: '' });
    expect(cat('ncfas')).toMatchObject({ enabled: false, legacy: true });
  });

  it('rates with the legends: strengths start at 3, comments are required for 1 or more (trauma: 1)', () => {
    const all = fields(CANS_OHP);
    const find = (k: string) => all.find((f) => f.key === k)!;
    expect(find('stOptimism')).toMatchObject({ type: 'rating', default: 3 });
    expect(find('stOptimism').scale?.anchors[0]?.label).toBe('Centerpiece strength');
    expect(find('ldFamily').scale?.anchors[3]?.label).toBe('ACT with immediacy, intensity');
    expect(find('ldFamilyComment').requiredWhen).toEqual({ field: 'ldFamily', between: [1, 3] });
    expect(find('trNeglectComment').requiredWhen).toEqual({ field: 'trNeglect', between: [1, 1] });
    const sub = find('rbRunawayPlanning');
    expect(sub).toMatchObject({ indent: true, requiredWhen: { field: 'rbRunaway', between: [1, 3] } });
    expect(find('ldMedicalPhysicalLifeThreat').indent).toBe(true);
    const base = synthetic(CANS_OHP);
    const given = { ...base, ldFamily: 2, ldFamilyComment: null, rbRunaway: 1, rbRunawayPlanning: null };
    expect(validateResponse(CANS_OHP, { ...given, rbRunaway: 0, ldFamily: 0 }, options)).toEqual([]);
    const errs = validateResponse(CANS_OHP, given, options).map((e) => e.field);
    expect(errs).toContain('ldFamilyComment');
    expect(errs).toContain('rbRunawayPlanning');
  });

  it('caregivers repeat per person; "No caregiver to identify" turns the requirement off', () => {
    const base = synthetic(CANS_OHP);
    const without = validateResponse(CANS_OHP, { ...base, currentCaregivers: [] }, options);
    expect(without.map((e) => e.field)).toContain('currentCaregivers');
    const none = { ...base, currentCaregivers: [], noCaregiver: true };
    expect(validateResponse(CANS_OHP, none, options)).toEqual([]);
    const fBase = synthetic(CANS_F);
    expect(validateResponse(CANS_F, { ...fBase, caregivers: [], noCaregiver: true }, options)).toEqual([]);
  });

  it('CANS-F shows the CANS child risk behaviours when Risk Behaviors is 2 or more', () => {
    const child = CANS_F.sections.find((s) => s.key === 'children')!;
    const risk = child.fields.find((f) => f.key === 'rbSuicideRisk')!;
    expect(risk.visibleWhen).toEqual({ field: 'cfRiskBehaviors', between: [2, 3] });
    const base = synthetic(CANS_F);
    const entry = (rating: number) => [
      {
        ...(base['children'] as never as Record<string, unknown>[])[0],
        cfRiskBehaviors: rating,
        cfRiskBehaviorsComment: 'SYN',
        rbSuicideRisk: undefined,
      },
    ];
    expect(validateResponse(CANS_F, { ...base, children: entry(1) as never }, options)).toEqual([]);
    const shown = validateResponse(CANS_F, { ...base, children: entry(2) as never }, options);
    expect(shown.map((e) => e.field)).toContain('children.0.rbSuicideRisk');
  });
});

describe('lethality scoring as a decision table (increment 212)', () => {
  const def: FormDefinition = {
    ...DV_LETHALITY,
    scoring: {
      ...DV_LETHALITY.scoring!,
      resolved: { points: DV_LETHALITY_POINTS, level: DV_LETHALITY_LEVEL },
    },
    sections: DV_LETHALITY.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) =>
        f.decision ? { ...f, decision: { ...f.decision, resolved: DV_LETHALITY_RESULT } } : f,
      ),
    })),
  };
  const check = fields(def).find((f) => f.key === 'checkOne')!;
  const answers = (yes: readonly string[], rest = 'no'): FormResponse =>
    Object.fromEntries(
      Array.from({ length: 11 }, (_, i) => `q${i + 1}`).map((k) => [k, yes.includes(k) ? 'yes' : rest]),
    );
  const result = (r: FormResponse) => liveDecision(def, check, r);

  it('any Yes on questions 1–3 is High-Danger based on score', () => {
    for (const q of ['q1', 'q2', 'q3']) expect(result(answers([q]))).toBe('high-danger-score');
    expect(scoreForm(def, answers(['q2']))?.totals).toEqual({ automatic: 1, count: 0 });
  });

  it('four or more Yes on questions 4–11 is High-Danger; three is not; Unknown counts nothing', () => {
    expect(result(answers(['q4', 'q5', 'q6']))).toBe('not-high-danger');
    expect(result(answers(['q4', 'q5', 'q6', 'q11']))).toBe('high-danger-score');
    expect(result(answers([], 'unknown'))).toBe('not-high-danger');
    expect(scoreForm(def, answers(['q4', 'q5', 'q6', 'q7', 'q8']))?.level).toBe('high-danger');
  });

  it('the screener may override to first responder belief, never to "not High-Danger"', () => {
    expect(result({ ...answers([]), checkOne: 'high-danger-belief' })).toBe('high-danger-belief');
    const refused = validateResponse(def, { ...synthetic(def), checkOne: 'not-high-danger' }, options);
    expect(refused.map((e) => e.field)).toContain('checkOne');
    expect(fields(def).find((f) => f.key === 'hotline')?.text).toContain('88788');
  });
});

describe('CANS Summary Sheet computation (increment 212)', () => {
  const def: FormDefinition = {
    ...CANS_OHP,
    ratingSummary: {
      ...CANS_OHP.ratingSummary!,
      rule: { ...CANS_OHP.ratingSummary!.rule!, resolved: CANS_QI_RULE },
    },
  };
  const base = synthetic(CANS_OHP);
  const answers: FormResponse = {
    ...base,
    qiServiceIntensity: null,
    qiQrtp: null,
    stOptimism: 0,
    stCommunityLife: 1,
    stSpiritualReligious: 2,
    trNeglect: 1,
    ldFamily: 2,
    beAnxiety: 3,
    currentCaregivers: [
      { ...(base['currentCaregivers'] as never as object[])[0], cgSupervision: 2 },
    ] as never,
    permanency: [{ ...(base['permanency'] as never as object[])[0], ppKnowledge: 3 }] as never,
  };
  const line = (k: string) => ratingSummary(def, answers)!.lines.find((l) => l.key === k)!.items;

  it('lists useful strengths, strengths to build, trauma rated 1 and actionable needs', () => {
    expect(line('centerpiece')).toEqual(['Optimism']);
    expect(line('strengthUsed')).toEqual(['Community Life']);
    expect(line('strengthDevelop')).toEqual(['Spiritual/Religious']);
    expect(line('strengthBuild')).toHaveLength(12);
    expect(line('traumaExperiences')).toEqual(['Neglect']);
    expect(line('youthAction')).toEqual(['Family']);
    expect(line('youthImmediate')).toEqual(['Anxiety']);
    expect(line('caregiverAction')).toEqual(['Supervision - CCG']);
    expect(line('caregiverImmediate')).toEqual(['Knowledge - PP1']);
    expect(line('emergingAdultAction')).toEqual([]);
    expect(ratingSummary(def, answers)!.actionable).toEqual({ action: 2, immediate: 2 });
  });

  it('works out the QI box with the (placeholder) rule, and a QI entry wins', () => {
    const qi = ratingSummary(def, answers)!.rule!.values;
    expect(qi.map((v) => [v.key, v.value, v.manual])).toEqual([
      ['serviceIntensity', 'moderate', false],
      ['qrtp', 'not-recommended', false],
    ]);
    const entered = ratingSummary(def, { ...answers, qiQrtp: 'recommended' })!.rule!.values[1];
    expect(entered).toMatchObject({ value: 'recommended', manual: true });
    expect(formFields(def).length).toBeGreaterThan(100);
  });
});
