import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import {
  ASSESSMENT_CATALOGUE,
  ASSESSMENT_FORM_REGISTRY,
  ASSESSMENT_REQUIRED_DOCUMENTS,
  ASSESSMENT_TIMEFRAMES,
  CJAMS_TEMPLATES,
  registeredFormKey,
} from './assessments-cjams.js';
import { PRODUCT_DEFAULTS } from './index.js';

const cat = (template: string) => evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0]!;
const forms = new Map(PRODUCT_DEFAULTS.forms.map((f) => [f.key, f]));

describe('assessment catalogue v4 and the form registry (increment 201)', () => {
  it('a registered template uses its registered form; every other one its placeholder', () => {
    expect(ASSESSMENT_CATALOGUE.version).toBe(4);
    // Increment 211: a later line for a template supersedes an earlier one.
    for (const e of ASSESSMENT_FORM_REGISTRY)
      expect(cat(e.template)['form']).toBe(
        ASSESSMENT_FORM_REGISTRY.findLast((x) => x.template === e.template)!.form.key,
      );
    expect(cat('safe-c')['form']).toBe('assessment.safety-in-home');
    expect(cat('pads')['form']).toBe('casework.pads');
    expect(registeredFormKey('shelter-care-authorization')).toBeNull();
    expect(cat('shelter-care-authorization')['form']).toBe('assessment.shelter-care-authorization');
    // Every form the catalogue names is shipped exactly once.
    for (const t of CJAMS_TEMPLATES) expect(forms.has(String(cat(t.key)['form'])), t.key).toBe(true);
    const keys = PRODUCT_DEFAULTS.forms.map((f) => `${f.key}@${f.version}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('only the exit survey is completed on save (A-4)', () => {
    const none = CJAMS_TEMPLATES.filter((t) => cat(t.key)['noApproval'] === true).map((t) => t.key);
    expect(none).toEqual(['ready-by-21-exit-survey']);
    const survey = forms.get('assessment.ready-by-21-exit-survey')!;
    // Increment 206: the real survey has no approval step and no supervisor name.
    const keys = survey.sections.flatMap((s) => s.fields.map((f) => f.key));
    expect(keys).not.toContain('supervisorName');
  });

  it('gates the out-of-home types and the in-home and out-of-home versions by program area (A-3)', () => {
    const areas = (k: string) => String(cat(k)['programAreas']);
    expect(areas('bid-educational-placement')).toBe('out-of-home');
    expect(areas('cans-ohp')).toBe('out-of-home');
    expect(areas('safe-c-ohp')).toBe('out-of-home');
    expect(areas('safe-c')).toBe('in-home-services,child-protection');
    expect(areas('cans-f')).toBe('in-home-services,child-protection');
    expect(areas('mfira')).toBe('');
    expect(areas('safety')).toBe('');
  });

  it('CANS reassessment every 6 months, by type and by program area (A-6)', () => {
    expect(cat('cans-ohp')['reassessEveryMonths']).toBe(6);
    expect(cat('mfira')['reassessEveryMonths']).toBe(0);
    expect(
      evaluate(ASSESSMENT_TIMEFRAMES, { template: 'cans-ohp', programArea: 'out-of-home' }).outputs[0],
    ).toEqual({ dueDays: null, reassessEveryMonths: 6 });
    expect(
      evaluate(ASSESSMENT_TIMEFRAMES, { template: 'cans-ohp', programArea: 'adoption' }).outputs,
    ).toEqual([]);
  });

  it('every template has a group; legacy templates are in the legacy group', () => {
    const groups = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'assessment-group')!.values;
    for (const t of CJAMS_TEMPLATES) {
      expect(groups.map((g) => g.key)).toContain(cat(t.key)['group']);
      if (t.legacy) expect(cat(t.key)['group']).toBe('legacy');
    }
  });

  it('a placeholder form asks for the completed agency form; registered instruments ask nothing yet (A-18)', () => {
    const docs = (template: string) => evaluate(ASSESSMENT_REQUIRED_DOCUMENTS, { template }).outputs;
    expect(docs('shelter-care-authorization')).toEqual([
      {
        document: 'completed-form',
        label: 'Completed agency form',
        category: 'case-records',
        required: false,
      },
    ]);
    expect(docs('safe-c')).toEqual([]);
    expect(docs('ncfas')).toEqual([]);
  });

  it('one status vocabulary for both cases (A-7)', () => {
    const status = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'assessment-status')!.values;
    expect(status.map((v) => [v.key, v.label])).toEqual([
      ['draft', 'Draft'],
      ['submitted', 'Review'],
      ['approved', 'Approved'],
      ['returned', 'Rejected'],
      ['completed', 'Completed'],
    ]);
  });
});
