import { evaluate } from '@ccwis/engine-rules';
import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import { ASSESSMENT_CATALOGUE } from './assessments-cjams.js';
import { CJAMS_TEMPLATES } from './assessments-templates.js';
import { ASSESSMENT_DUE } from './casework-closure-cjams.js';
import { COMPLETION_SETTINGS } from './cps-completion.js';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!.values;
const cat = (template: string) => evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0]!;

describe('CJAMS assessment template catalogue (increment 154)', () => {
  it('the CPS-IR grid lists the 17 CJAMS titles in the CJAMS order (v1 @40m38s–40m40s)', () => {
    expect(table('assessment-type').map((v) => v.label)).toEqual([
      'Caregiver Substance Use Screening',
      'Best Interest Determination for Educational Placement',
      'CANS-Out of Home Placement Service',
      'CANS-F',
      'Home Health Report',
      'LAP (Lethality Assessment Program)',
      'Domestic Violence Lethality Screen (Legacy)',
      'Family Risk Reassessment',
      'Family Risk Assessment',
      'NCFAS',
      'Notification of Placement-Entry and Exit Receipt',
      'Quick Youth Indicators for Trafficking (QYIT)',
      'Sex Trafficking(CST) Screening Interview',
      // Increment 201 (owner decision Q1): also an assessment type.
      'Shelter Care Authorization and Date of Hearing',
      'Transition to Adulthood Exit Survey',
      'Risk Assessment Legacy',
      'Safety Assessment',
      'Safety Assessment: Out-of-Home Placement',
      // The product's generic instruments (CPS-AR and risk of harm use them); CW-ASMT-009: told
      // apart from the CJAMS Safety Assessment, in the same capitals.
      'Safety Assessment: CPS Response',
      'Risk Assessment: CPS Response',
    ]);
  });

  it('the in-home grid adds its own templates (v3 @37m42s–39m06s, @44m42s)', () => {
    const keys = table('inhome-assessment-type').map((v) => v.key);
    expect(keys).toHaveLength(24); // increment 208: life skills
    for (const k of [
      'facilitated-meeting-referral',
      'placement-request-attachment-a',
      'qi-assessment-attachment-b',
      'sila',
      'transportation-plan-school-of-origin',
    ])
      expect(keys).toContain(k);
    expect(table('assessment-type').map((v) => v.key)).not.toContain('sila');
  });

  it('DUE DAYS as the CPS-IR grid shows them; SAFE-C OHP blank', () => {
    const due = Object.fromEntries(CJAMS_TEMPLATES.map((t) => [t.key, cat(t.key)['dueDays']]));
    expect(due).toMatchObject({ 'cans-f': 60, 'md-family-risk-reassessment': 60, mfira: 60, 'safe-c': 10 });
    expect(due['safe-c-ohp']).toBe(0);
    expect(Object.values(due).filter((d) => d !== 0)).toHaveLength(4);
  });

  it('rows without a launch icon are legacy; licensed instruments are off until the agency enables them', () => {
    const legacy = CJAMS_TEMPLATES.filter((t) => cat(t.key)['legacy'] === true).map((t) => t.key);
    expect(legacy).toEqual([
      'dv-lethality-legacy',
      'ncfas',
      'qi-assessment-attachment-b',
      'cst-screening-interview',
      'risk-assessment-legacy',
    ]);
    const off = CJAMS_TEMPLATES.filter((t) => cat(t.key)['enabled'] === false).map((t) => t.key);
    // Increment 212 (Q5): CANS out-of-home, CANS-F and the lethality screen are on.
    expect(off).toEqual(['ncfas']);
    expect(cat('safe-c')).toMatchObject({ enabled: true, legacy: false, category: 'safety' });
    expect(cat('pads')).toMatchObject({ form: 'casework.pads', category: '' });
  });

  it('every template has a form; the placeholder asks the generic header, then the approval section', () => {
    const forms = new Map(PRODUCT_DEFAULTS.forms.map((f) => [f.key, f]));
    for (const t of CJAMS_TEMPLATES) expect(forms.has(String(cat(t.key)['form'])), t.key).toBe(true);
    const sila = forms.get('assessment.shelter-care-authorization')!; // increments 207-210: the others have real forms
    const fields = sila.sections.flatMap((s) => s.fields);
    expect(fields.map((f) => f.key)).toEqual([
      'about',
      'completedOn',
      'completedBy',
      'summary',
      'attachment',
      // Increment 201 (A-10): every placeholder form ends with the approval section.
      'supervisorName',
      'workerName',
      'caseworkerComments',
      'caseworkerSignature',
    ]);
    expect(fields.find((f) => f.key === 'attachment')).toMatchObject({ optionsFrom: 'case.documents' });
    const problems = validateResponse(sila, {}, () => []).map((p) => p.message);
    expect(problems).toEqual(
      expect.arrayContaining(['Please select Date Completed', 'Please enter Summary']),
    );
    expect(
      validateResponse(sila, { completedOn: '2026-11-01', summary: 'SYN', attachment: 'SYN-DOC' }, (t) =>
        t === 'case.documents' ? ['SYN-DOC'] : [],
      ),
    ).toEqual([]);
  });

  it('"Approved CANS-F" is an optional completion item; the reassessment is not due on an in-home case', () => {
    expect(evaluate(COMPLETION_SETTINGS, { setting: 'optional-assessments' }).outputs[0]).toEqual({
      value: 'cans-f',
    });
    expect(
      evaluate(ASSESSMENT_DUE, { caseType: 'in-home', template: 'md-family-risk-reassessment' }).outputs[0],
    ).toMatchObject({ noDue: true });
    expect(evaluate(ASSESSMENT_DUE, { caseType: 'in-home', template: 'safe-c' }).outputs[0]).toMatchObject({
      workingDays: 7,
    });
  });
});
