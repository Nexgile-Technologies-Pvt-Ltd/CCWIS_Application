import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const labels = (key: string) => table(key).values.map((v) => v.label);

/** Increment 242: the removal form's master lists, wording and rules against spec part B, B4. */
describe('increment 242 removal form defaults (B4)', () => {
  it('placed on entry starts with the video list, word for word', () => {
    expect(labels('placement-on-entry').slice(0, 6)).toEqual([
      'Adult Correctional Facility',
      'Agency Foster Home',
      'Detention',
      'Group Home',
      'Kinship Home (Relative or "Fictive Kin")',
      'Medical Hospital',
    ]);
  });

  it('the 33 circumstances keep their AFCARS mapping and put Sex Trafficking before Sexual Abuse', () => {
    const values = table('removal-reason').values;
    expect(values).toHaveLength(33);
    expect(values.every((v) => v.federalMapping?.['afcars'] === v.key)).toBe(true);
    const at = (label: string) => values.findIndex((v) => v.label === label);
    expect(at('Sex Trafficking')).toBe(at('Sexual Abuse') - 1);
  });

  it('reasonable efforts: the video options and the two emergency statements', () => {
    const efforts = labels('reasonable-efforts');
    expect(efforts.slice(0, 6)).toEqual([
      'Child Care',
      'Child Oriented Activity',
      'Chore Services',
      'Day Care',
      'Domestic Violence Services',
      'Emergency Assistance',
    ]);
    expect(efforts.slice(-2)).toEqual([
      'Due to an alleged emergency situation, removal from the home is reasonable under the circumstances',
      'Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made',
    ]);
    expect(labels('no-efforts-reason')).toEqual([
      'Aggravated circumstances exists',
      'Imminent danger exists',
      'Safety Influences exists and can not be controlled with an in-home safety plan',
      'Youth and/or community safety influences exist and cannot be controlled by in-home safety plan',
    ]);
  });

  it('only the emergent-nature statement asks the reason for not making efforts', () => {
    const asks = (effort: string) =>
      evaluate(rule('casework.reasonable-efforts-reason'), { effort }).outputs[0]?.['reasonRequired'];
    const keys = table('reasonable-efforts').values.map((v) => v.key);
    expect(keys.filter((k) => asks(k) === true)).toEqual(['emergent-no-efforts']);
  });

  it('the disability band: the diagnosed answers and the 11 items in the video wording', () => {
    expect(labels('disability-diagnosed')).toEqual([
      'Select Disability',
      'Exam or assessment conducted and none of the conditions apply',
    ]);
    expect(labels('afcars-condition')).toEqual([
      'ADHD',
      'Autism Spectrum Disorder',
      'Developmental Delay',
      'Developmental Disability',
      'Hearing Impairment and Deafness',
      'Intellectual Disability',
      'Mental/Emotions Disorder',
      'Orthopedic Impairment or Other Physical Condition',
      'Other Diagnosed Condition',
      'Serious Mental Disorders',
      'Visual Impairment and Blindness',
    ]);
  });

  it('the form text is the video wording', () => {
    const text = Object.fromEntries(table('removal-form-text').values.map((v) => [v.key, v.label]));
    expect(text).toMatchObject({
      'circumstances-instruction':
        'Please review the following list of Circumstances at Removal and select ALL that apply to this child.',
      'disability-instruction': 'Please answer all the questions below.',
      'disability-reset-confirm':
        "This action will reset all individual disabilities marked as 'Yes/Unknown' to 'No', Are you sure you want to proceed?",
      'disabilities-saved': 'Disabilities Saved successfully',
      'required-field': 'Please fill required field',
      sent: 'Child Removal Information sent to supervisor for approval',
      approved: 'Child removal approved successfully',
    });
    expect(labels('shelter-completed-by')).toEqual(['Uploaded Manually', 'Uploaded via System']);
  });

  it('the start date checklist v3: B4 wording and order, every item blocking', () => {
    const checklist = rule('casework.removal-start-checklist');
    expect(checklist.version).toBe(3);
    const out = (check: string) => evaluate(checklist, { check }).outputs[0] ?? {};
    const rows = ['legal-custody', 'birth-date', 'under-18', 'citizenship']
      .map((c) => out(c))
      .sort((a, b) => Number(a['order']) - Number(b['order']));
    expect(rows.map((r) => [r['label'], r['blocking']])).toEqual([
      ['child has an active legal custody record', true],
      ['child is not over the age of 18', true],
      ['Primary citizenship required', true],
      ['birth date on or before removal date', true],
    ]);
  });

  it('legal custody comes from the court custodian', () => {
    const custody = (custodian: string) =>
      evaluate(rule('casework.removal-legal-custody'), { custodian }).outputs[0]?.['legalCustody'];
    const known = table('legal-custody').values.map((v) => v.key);
    for (const { key } of table('custodian-type').values) expect(known, key).toContain(custody(key));
    expect(custody('agency')).toBe('agency');
    expect(custody('parent')).toBe('shared');
  });
});
