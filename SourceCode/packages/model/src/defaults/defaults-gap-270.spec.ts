import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { GAP_DISCLOSURE_DERIVED, GAP_DISCLOSURE_YES } from './guardianship-270.js';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const form = (key: string) => PRODUCT_DEFAULTS.forms.find((f) => f.key === key)!;

/** Increment 270 (GAP2-8, GAP2-9, GAP2-14, GAP2-19, GAP3-9; Q6). */
describe('increment 270 guardianship disclosure and closing defaults', () => {
  it('the disclosure checklist has the video sixteen items, items 1-5 read-only, three Yes/No/NA at NA', () => {
    const f = form('casework.gap-disclosure');
    expect(f.version).toBe(2);
    expect(PRODUCT_DEFAULTS.forms.filter((x) => x.key === 'casework.gap-disclosure')).toHaveLength(1);
    const fields = f.sections.flatMap((s) => s.fields);
    const items = fields.filter((x) => GAP_DISCLOSURE_YES.includes(x.key));
    expect(items).toHaveLength(16);
    expect(items[0]!.label).toBe(
      '1. The child has been committed to the agency and placed with the provider for at least six (6) months.',
    );
    expect(items[15]!.label).toMatch(
      /^16\. The caregiver understands that the assistance will immediately be suspended/,
    );
    expect(items.filter((x) => x.readOnly).map((x) => x.key)).toEqual([...GAP_DISCLOSURE_DERIVED]);
    expect(items.every((x) => x.required && x.codeTable === 'yes-no')).toBe(true);
    expect(fields.find((x) => x.key === 'orientationOn')).toMatchObject({
      required: true,
      visibleWhen: { field: 'orientation', equals: 'yes' },
    });
    const na = fields.filter((x) => x.codeTable === 'yes-no-na');
    expect(na.map((x) => [x.key, x.default, Boolean(x.required)])).toEqual([
      ['consultation14', 'na', false],
      ['attachedPrimary', 'na', false],
      ['attachedSecondary', 'na', false],
    ]);
    expect(fields.find((x) => x.key === 'disclosureOn')).toMatchObject({ readOnly: true });
  });

  it('family foster homes are approved for guardianship assistance; congregate care is not', () => {
    const allowed = (structure: string, setting: string) =>
      evaluate(rule('casework.gap-placement-structures'), { structure, setting }).outputs[0]?.['allowed'];
    expect(allowed('relative-foster-care', 'foster-family-relative')).toBe(true);
    expect(allowed('group-home', 'group-home-staff')).toBe(false);
    expect(allowed('', 'foster-family-relative')).toBe(true);
    expect(allowed('', 'residential-facility')).toBe(false);
  });

  it('the subsidy rate waits for the saved closing checklist; the supervisor approves or denies', () => {
    const order = rule('casework.gap-step-order');
    expect(order.version).toBe(2);
    expect(evaluate(order, { step: 'subsidy-rate' }).outputs[0]).toMatchObject({
      after: 'closing',
      needs: 'saved',
    });
    expect(evaluate(order, { step: 'closing' }).outputs[0]!['firstMessage']).toBe(
      'Save the closing checklist first.',
    );
    for (const kind of ['casework.gap-disclosure', 'casework.gap-application'])
      expect(evaluate(rule('work.approval-decisions'), { kind }).outputs[0]).toMatchObject({
        returnLabel: 'Deny',
        returnedWord: 'Denied',
      });
  });
});
