import {
  definitionProblems,
  type FormResponse,
  liveDecision,
  missingRequired,
  validateResponse,
  decisionField,
} from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { ASSESSMENT_CATALOGUE, registeredFormKey } from './assessments-cjams.js';
import { PADS, PADS_ITEMS, PADS_REFERRAL, SUBSTANCE_SCREEN_OFFICES } from './assessments-screening.js';
import { EXIT_SURVEY, QYIT, QYIT_ITEMS, QYIT_REFERRAL } from './assessments-screening-youth.js';
import { PRODUCT_DEFAULTS } from './index.js';

const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const people: Record<string, string[]> = {
  'case.persons': ['SYN-P1', 'SYN-P2'],
  'case.children': ['SYN-P2'],
  'org.counties': ['SYN-OU-1'],
};
const options = (t: string) => people[t] ?? codes.get(t) ?? [];
/** The decision tables attached, as the server serves a form. */
const resolved = (def: typeof PADS, table: typeof PADS_REFERRAL) => ({
  ...def,
  sections: def.sections.map((s) => ({
    ...s,
    fields: s.fields.map((f) =>
      f.type === 'decision' && f.decision ? { ...f, decision: { ...f.decision, resolved: table } } : f,
    ),
  })),
});
const live = (def: typeof PADS, table: typeof PADS_REFERRAL, answers: FormResponse) => {
  const d = resolved(def, table);
  return liveDecision(d, decisionField(d)!, answers);
};
const allNo = (items: readonly string[]) => Object.fromEntries(items.map((k) => [k, 'no']));

describe('increment 206 screening instruments', () => {
  it('every form is a sound stepper form and is registered for its template', () => {
    for (const f of [PADS, QYIT, EXIT_SURVEY]) {
      expect(definitionProblems(f), f.key).toEqual([]);
      expect(f.stepper).toBe(true);
    }
    expect(registeredFormKey('pads')).toBe('casework.pads');
    expect(registeredFormKey('qyit')).toBe('assessment.qyit');
    expect(registeredFormKey('ready-by-21-exit-survey')).toBe('assessment.ready-by-21-exit-survey');
    const forms = PRODUCT_DEFAULTS.forms.filter((f) =>
      ['casework.pads', 'assessment.qyit', 'assessment.ready-by-21-exit-survey'].includes(f.key),
    );
    expect(forms.map((f) => `${f.key}@${f.version}`).sort()).toEqual([
      'assessment.qyit@3',
      'assessment.ready-by-21-exit-survey@3',
      'casework.pads@2',
    ]);
    // Approval follows the lifecycle: the screening and the trafficking screen end with it; the
    // exit survey has no approval step (Completed on save).
    expect(PADS.sections.at(-1)).toMatchObject({ key: 'approval', approval: true });
    expect(QYIT.sections.at(-1)).toMatchObject({ key: 'approval', approval: true });
    expect(EXIT_SURVEY.sections.some((s) => s.approval)).toBe(false);
    expect(evaluate(ASSESSMENT_CATALOGUE, { template: 'ready-by-21-exit-survey' }).outputs[0]).toMatchObject({
      noApproval: true,
      form: 'assessment.ready-by-21-exit-survey',
    });
    // Every code table a form names ships.
    for (const f of [PADS, QYIT, EXIT_SURVEY])
      for (const s of f.sections)
        for (const field of s.fields)
          if (field.codeTable) expect(codes.has(field.codeTable), field.key).toBe(true);
  });

  it('caregiver screening: every Part I item is required, a client is required, comments and dates on Yes', () => {
    const missing = missingRequired(PADS, {}, options).map((m) => m.field);
    expect(missing).toEqual(expect.arrayContaining(['clients', ...PADS_ITEMS]));
    expect(PADS_ITEMS).toHaveLength(13);
    const answers: FormResponse = {
      clients: [{ person: 'SYN-P1', dob: '1990-01-02', address: '1 Example Street', contact: '555-0100' }],
      ...allNo(PADS_ITEMS),
      q7: 'yes',
      q7Date: '2026-10-01',
      q7Comment: 'SYN comment',
    };
    expect(validateResponse(PADS, answers, options)).toEqual([]);
    // A client not on the case is refused.
    expect(
      validateResponse(PADS, { ...answers, clients: [{ person: 'SYN-OTHER' }] }, options).length,
    ).toBeGreaterThan(0);
    const fields = PADS.sections.flatMap((s) => s.fields);
    expect(fields.find((f) => f.key === 'q7Date')?.visibleWhen).toEqual({ field: 'q7', equals: 'yes' });
    expect(fields.find((f) => f.key === 'q1Comment')?.visibleWhen).toEqual({ field: 'q1', equals: 'yes' });
  });

  it('caregiver screening: the referral hint comes from the rule and never blocks', () => {
    const none = allNo(PADS_ITEMS);
    expect(live(PADS, PADS_REFERRAL, none)).toBe('not-required');
    expect(live(PADS, PADS_REFERRAL, { ...none, q3: 'yes' })).toBe('recommended');
    expect(live(PADS, PADS_REFERRAL, { ...none, q12: 'yes' })).toBe('recommended');
    // Item 13 (an observation) and the other observations recorded recommend it too.
    expect(live(PADS, PADS_REFERRAL, { ...none, q13: 'yes' })).toBe('recommended');
    expect(live(PADS, PADS_REFERRAL, { ...none, otherComments: 'SYN observation' })).toBe('recommended');
    const hint = PADS.sections.flatMap((s) => s.fields).find((f) => f.key === 'referralHint');
    expect(hint).toMatchObject({ type: 'decision', decision: { manual: [] } });
    expect(hint?.required).toBeUndefined();
  });

  it('caregiver screening: the office list is an empty, admin-editable COLLECT rule', () => {
    expect(SUBSTANCE_SCREEN_OFFICES).toMatchObject({
      key: 'assessment.substance-screen-offices',
      hitPolicy: 'COLLECT',
      inputs: ['office'],
      outputs: ['template'],
      rules: [],
    });
    expect(PRODUCT_DEFAULTS.rules.map((r) => r.key)).toContain('assessment.substance-screen-offices');
    // An agency's row (configuration) names an office and the assessment required there.
    const configured = {
      ...SUBSTANCE_SCREEN_OFFICES,
      rules: [{ id: 'demo', when: [{ eq: 'SYN-OU-1' }], then: { template: 'pads' } }],
    };
    expect(evaluate(configured, { office: 'SYN-OU-1' }).outputs).toEqual([{ template: 'pads' }]);
    expect(evaluate(configured, { office: 'SYN-OU-2' }).outputs).toEqual([]);
  });

  it('trafficking screen: items are required unless the youth refused; any Yes defaults the referral to Yes', () => {
    const base = { youth: [{ person: 'SYN-P2' }], refused: false, completedAt: '2026-11-04T10:00' };
    const missing = missingRequired(QYIT, base, options).map((m) => m.field);
    expect(missing).toEqual(QYIT_ITEMS);
    expect(missingRequired(QYIT, { ...base, refused: true }, options)).toEqual([]);
    // Yes / No / Skip.
    expect(validateResponse(QYIT, { ...base, ...allNo(QYIT_ITEMS), item2: 'skip' }, options)).toEqual([]);
    // The youth comes from the case's children.
    expect(
      validateResponse(QYIT, { ...base, refused: true, youth: [{ person: 'SYN-P1' }] }, options).length,
    ).toBe(1);
    expect(live(QYIT, QYIT_REFERRAL, allNo(QYIT_ITEMS))).toBe('no');
    expect(live(QYIT, QYIT_REFERRAL, { ...allNo(QYIT_ITEMS), item4: 'yes' })).toBe('yes');
    // The worker may still choose either answer.
    expect(live(QYIT, QYIT_REFERRAL, { ...allNo(QYIT_ITEMS), item4: 'yes', referralRequired: 'no' })).toBe(
      'no',
    );
    expect(codes.get('qyit-referral')).toEqual(['regional-navigator']);
  });

  it('exit survey: only an eligible youth answers the questions; jurisdiction from the county list', () => {
    const youth = [{ person: 'SYN-P1', personId: 'SYN-100', firstInitial: 'A', lastInitial: 'S' }];
    const notEligible = { youth, eligible: 'no-runaway', jurisdiction: 'SYN-OU-1' };
    expect(validateResponse(EXIT_SURVEY, notEligible, options)).toEqual([]);
    const eligible = missingRequired(EXIT_SURVEY, { ...notEligible, eligible: 'yes' }, options).map(
      (m) => m.field,
    );
    expect(eligible).toContain('housing');
    expect(eligible).toContain('income');
    expect(eligible).not.toContain('jobTraining');
    expect(eligible).not.toContain('housingFor');
    expect(
      missingRequired(EXIT_SURVEY, { ...notEligible, eligible: 'yes', housing: 'yes' }, options).map(
        (m) => m.field,
      ),
    ).toContain('housingFor');
    expect(
      validateResponse(EXIT_SURVEY, { ...notEligible, jurisdiction: 'SYN-ELSEWHERE' }, options),
    ).toHaveLength(1);
    // One character per initial.
    expect(
      validateResponse(EXIT_SURVEY, { ...notEligible, youth: [{ ...youth[0], firstInitial: 'AB' }] }, options)
        .length,
    ).toBe(1);
    expect(codes.get('exit-survey-eligibility')).toHaveLength(5);
  });
});
