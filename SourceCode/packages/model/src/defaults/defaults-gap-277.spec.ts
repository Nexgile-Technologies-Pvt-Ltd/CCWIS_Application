import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const form = (key: string) => PRODUCT_DEFAULTS.forms.find((f) => f.key === key)!;
const labels = (key: string) => form(key).sections.flatMap((s) => s.fields.map((f) => f.label));
const keys = (key: string) => form(key).sections.flatMap((s) => s.fields.map((f) => f.key));
const options = () => ['yes', 'no'];

/** Increment 277 (GAP4-38; Q7): the annual review forms of guardianship and adoption. */
describe('increment 277 annual review forms', () => {
  it('asks the guardianship video ten Yes/No questions, every one required', () => {
    const gap = 'finance.gap-annual-review';
    expect(form(gap).version).toBe(1);
    expect(labels(gap)).toEqual([
      'Guardian is legally responsible for child?',
      'Guardian provides financial support for child.',
      'Child currently resides with guardian (or primary residence if away at school).',
      'Child is currently attending school.',
      'Is the required document for education and/or healthcare provided?',
      'Will the child reach 18th birthday during the next 12 months?',
      'Child has a mental or physical disability warranting continuation of assistance?',
      'Child is enrolled in educational or vocational training program?',
      'Child is participating in a program or activity that removes barriers to employment?',
      'Indicate that the form is complete.',
    ]);
    expect(validateResponse(form(gap), {}, options)).toHaveLength(10);
    const all = Object.fromEntries(keys(gap).map((k) => [k, 'yes']));
    expect(validateResponse(form(gap), all, options)).toEqual([]);
  });

  it('is a separate adoption form with the same questions for adoptive parents (Q7)', () => {
    const adp = 'finance.adoption-annual-review';
    expect(form(adp).version).toBe(1);
    expect(keys(adp)).toEqual(keys('finance.gap-annual-review'));
    expect(labels(adp).slice(0, 3)).toEqual([
      'Adoptive parent is legally responsible for child?',
      'Adoptive parent provides financial support for child.',
      'Child currently resides with adoptive parent (or primary residence if away at school).',
    ]);
    expect(labels(adp).slice(3)).toEqual(labels('finance.gap-annual-review').slice(3));
  });

  it('keeps the review workflow guard answers-complete', () => {
    const wf = PRODUCT_DEFAULTS.workflows.find((w) => w.key === 'finance.subsidy-review')!;
    expect(wf.transitions.find((t) => t.action === 'submit')?.guards).toEqual(['answers-complete']);
  });
});
