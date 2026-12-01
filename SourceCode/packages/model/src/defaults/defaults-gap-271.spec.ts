import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const workflow = (key: string) => PRODUCT_DEFAULTS.workflows.find((w) => w.key === key)!;
const codes = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const parameter = (setting: string) =>
  evaluate(rule('finance.subsidy-parameters'), { setting }).outputs[0]?.['value'];

/** Increment 271 (ADR-014, Q-SUB): the guardianship and adoption subsidy model defaults. */
describe('increment 271 subsidy model defaults', () => {
  it('ships the five workflows, each approved or denied by the case supervisor', () => {
    for (const key of [
      'finance.subsidy-agreement',
      'finance.subsidy-rate',
      'finance.subsidy-review',
      'finance.subsidy-suspension',
      'finance.subsidy-change',
    ]) {
      const w = workflow(key);
      expect(w, key).toBeDefined();
      expect(w.initial).toBe('incomplete');
      expect(w.states.map((s) => s.key)).toEqual(
        expect.arrayContaining(['incomplete', 'review', 'approved', 'denied']),
      );
      const approve = w.transitions.find((t) => t.action === 'approve')!;
      expect(approve).toMatchObject({ from: ['review'], to: 'approved' });
      expect(approve.approval?.approverRoles).toEqual(['casework.case.approve']);
      expect(w.transitions.find((t) => t.action === 'deny')).toMatchObject({
        from: ['review'],
        to: 'denied',
        roles: ['casework.case.approve'],
      });
      const submit = w.transitions.find((t) => t.action === 'submit')!;
      expect(submit.to).toBe('review');
      expect(submit.from).toEqual(expect.arrayContaining(['incomplete', 'denied']));
      expect(submit.roles).toEqual(['casework.case.use']);
    }
  });

  it('lets an approved rate period end early and an approved suspension change, through review', () => {
    expect(workflow('finance.subsidy-rate').transitions.find((t) => t.action === 'end-early')).toMatchObject({
      from: ['approved'],
      to: 'review',
    });
    expect(
      workflow('finance.subsidy-suspension').transitions.find((t) => t.action === 'submit')?.from,
    ).toContain('approved');
    expect(workflow('finance.subsidy-agreement').states.find((s) => s.key === 'ended')?.terminal).toBe(true);
  });

  it('holds the parameters: 18, 21, 365 days, 1 year, 12 / 365, partial months only, 30 days, 12 months', () => {
    expect(parameter('end-age')).toBe(18);
    expect(parameter('max-extended-age')).toBe(21);
    expect(parameter('rate-max-days')).toBe(365);
    expect(parameter('rate-default-years')).toBe(1);
    expect(parameter('daily-rate-months-per-year')).toBe(12);
    expect(parameter('daily-rate-days-per-year')).toBe(365);
    expect(parameter('daily-rate-partial-months-only')).toBe(1);
    expect(parameter('auto-suspend-after-days')).toBe(30);
    expect(parameter('annual-review-months')).toBe(12);
  });

  it('caps the rate at the last placement board rate: refused for guardianship, state office for adoption (Q10)', () => {
    const cap = (program: string) => evaluate(rule('finance.subsidy-rate-cap'), { program }).outputs[0];
    expect(cap('guardianship')).toMatchObject({ capSource: 'last-placement-board-rate', aboveCap: 'refuse' });
    expect(cap('guardianship')?.['message']).toBe(
      'The monthly amount cannot exceed the foster care rate of {cap}.',
    );
    expect(cap('adoption')).toMatchObject({
      capSource: 'last-placement-board-rate',
      aboveCap: 'state-office-approval',
    });
  });

  it('types each agreement by program, Title IV-E funding and monthly payment', () => {
    const types = codes('subsidy-agreement-type').values.map((v) => v.key);
    const table = rule('finance.subsidy-agreement-type');
    expect(table.rules.map((r) => (r.when[0] as { eq: string }).eq).sort()).toEqual([...types].sort());
    const of = (agreementType: string) => evaluate(table, { agreementType }).outputs[0];
    expect(of('title-iv-e-guardianship')).toEqual({
      program: 'guardianship',
      titleIvE: true,
      paysMonthly: true,
    });
    expect(of('state-guardianship')).toEqual({ program: 'guardianship', titleIvE: false, paysMonthly: true });
    expect(of('title-iv-e-adoption')).toEqual({ program: 'adoption', titleIvE: true, paysMonthly: true });
    expect(of('title-iv-e-adoption-medicaid-only')?.['paysMonthly']).toBe(false);
    expect(types.filter((t) => of(t)?.['program'] === 'adoption')).toHaveLength(4);
  });

  it('labels the video values and the system suspension reason', () => {
    expect(codes('subsidy-agreement-type').values.map((v) => v.label)).toEqual([
      'Title IV-E Guardianship Assistance Agreement',
      'State/Tribal Guardianship Assistance Agreement',
      'Adoption Title IV-E Agreement Medicaid Only',
      'Adoption Title IV-E Agreement non-recurring expense only',
      'State/Tribal Adoption Assistance Agreement',
      'Title IV-E Adoption assistance agreement',
    ]);
    expect(codes('subsidy-suspension-reason').values[0]).toEqual({
      key: 'child-entered-out-of-home-care',
      label: 'Child entered out-of-home placement (system generated)',
    });
    expect(codes('subsidy-change-kind').values.map((v) => v.key)).toEqual(['switch-payee', 'extension']);
    for (const key of [
      'subsidy-program',
      'subsidy-rate-type',
      'subsidy-special-needs-basis',
      'subsidy-placed-from',
      'subsidy-placed-by',
      'subsidy-end-reason',
    ]) {
      expect(codes(key)?.values.length, key).toBeGreaterThan(0);
    }
  });
});
