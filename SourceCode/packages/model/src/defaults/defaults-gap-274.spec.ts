import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const form = () => PRODUCT_DEFAULTS.forms.find((f) => f.key === 'finance.gap-finalization-checklist')!;
const options = (t: string) => (t === 'yes-no' ? ['yes', 'no'] : ['yes', 'no', 'na']);
const missing = (answers: Record<string, unknown>) =>
  validateResponse(form(), answers as never, options).map((p) => p.field);

/** Increment 274 (GAP1-34, GAP1-47): the finalization checklist asks as the video does. */
describe('increment 274 guardianship finalization checklist', () => {
  it('with no cash assistance only the first question is asked', () => {
    expect(form().version).toBe(1);
    expect(missing({})).toEqual(['tanf']);
    expect(missing({ tanf: 'no' })).toEqual([]);
  });

  it('cash assistance asks the amount, the income-assistance agency and child support', () => {
    expect(missing({ tanf: 'yes' })).toEqual([
      'tanfAmountCents',
      'incomeAgencyNotified',
      'childSupportNotified',
    ]);
    expect(
      missing({
        tanf: 'yes',
        tanfAmountCents: 25000,
        incomeAgencyNotified: 'yes',
        childSupportNotified: 'na',
      }),
    ).toEqual(['incomeAgencyNotifiedOn', 'caregiverToldChildSupport']);
    expect(
      missing({
        tanf: 'yes',
        tanfAmountCents: 25000,
        incomeAgencyNotified: 'no',
        childSupportNotified: 'yes',
      }),
    ).toEqual([]);
  });

  it('uses generic names only', () => {
    const labels = form()
      .sections.flatMap((s) => s.fields.map((f) => f.label))
      .join(' ');
    expect(labels).toContain('cash assistance (TANF)');
    expect(labels).toContain('income-assistance agency');
    expect(labels).not.toMatch(/TCA|FIA/);
  });
});
