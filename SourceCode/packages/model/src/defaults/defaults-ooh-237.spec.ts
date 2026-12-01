import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key);

/** Increment 237 (OOH-39, OOH-41; spec part B, B12 visitation plan and B13 service log). */
describe('increment 237 visitation plan and service log defaults', () => {
  it('lists the visitation and service log code tables with unique keys', () => {
    for (const key of [
      'visit-court-ordered',
      'visit-conditions',
      'visit-duration',
      'visit-location',
      'visit-transportation',
      'service-log-kind',
      'service-log-service-type',
      'service-end-reason',
    ]) {
      const t = table(key);
      expect(t?.values.length, key).toBeGreaterThan(0);
      expect(new Set(t!.values.map((v) => v.key)).size).toBe(t!.values.length);
    }
    expect(table('visit-court-ordered')!.values.map((v) => v.key)).toContain('ordered-not-to-visit');
    expect(table('visit-conditions')!.values.map((v) => v.label)).toEqual(['Supervised', 'Unsupervised']);
    expect(table('service-log-kind')!.values.map((v) => v.label)).toEqual([
      'Vendor services (paid)',
      'Agency provided (unpaid)',
    ]);
  });

  it('requires a visitation plan for a child in out-of-home care', () => {
    const t = rule('casework.visitation-plan-required');
    expect(evaluate(t, { inCare: true }).outputs[0]).toEqual({
      required: true,
      message: 'A child in out-of-home care must have a visitation plan.',
    });
    expect(evaluate(t, { inCare: false }).outputs[0]?.['required']).toBe(false);
  });

  it('forces No visits allowed when the court ordered no visits', () => {
    const t = rule('casework.visitation-plan-fields');
    expect(evaluate(t, { courtOrdered: 'ordered-not-to-visit', noVisits: false }).outputs[0]).toEqual({
      noVisitsForced: true,
      frequency: false,
      explanation: true,
    });
    expect(evaluate(t, { courtOrdered: 'no', noVisits: true }).outputs[0]?.['frequency']).toBe(false);
    expect(evaluate(t, { courtOrdered: null, noVisits: false }).outputs[0]?.['frequency']).toBe(true);
  });

  it('requires the B13 fields by kind, and words frequency and duration as B13 does', () => {
    const fields = (kind: string) =>
      String(evaluate(rule('casework.service-log-fields'), { kind }).outputs[0]?.['fields']).split(',');
    expect(fields('vendor')).toEqual([
      'providerId',
      'serviceType',
      'programAssignmentId',
      'frequency',
      'duration',
      'estimatedStart',
      'estimatedEnd',
    ]);
    expect(fields('agency')).toEqual(['frequency', 'duration', 'estimatedStart', 'estimatedEnd']);
    const message = (field: string) =>
      evaluate(rule('casework.service-log-messages'), { field }).outputs[0]?.['message'];
    expect(message('frequency')).toBe('Please enter valid Frequency.');
    expect(message('duration')).toBe('Please enter valid Duration.');
  });
});
