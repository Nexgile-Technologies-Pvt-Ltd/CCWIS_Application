import { evaluate } from '@ccwis/engine-rules';
import { GAP_STEP_KEYS, PRODUCT_DEFAULTS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import {
  documentStepStatus,
  type GapStepKey,
  type GapStepRule,
  type GapStepStatus,
  gapSteps,
} from './guardianship-step-order.js';

const table = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.gap-step-order')!;
const rules: GapStepRule[] = GAP_STEP_KEYS.map((key) => {
  const o = evaluate(table, { step: key }).outputs[0]!;
  return {
    key,
    order: Number(o['order']),
    label: String(o['label']),
    after: String(o['after']),
    needs: String(o['needs']),
    firstMessage: String(o['firstMessage']),
  };
});
const SUBSIDY: GapStepKey[] = ['agreement', 'subsidy-rate', 'annual-review', 'suspension'];
const run = (given: Partial<Record<GapStepKey, GapStepStatus>>, missing = SUBSIDY) =>
  gapSteps(rules, (k) => (missing.includes(k) ? 'not-available' : (given[k] ?? 'not-started')));
const lock = (steps: ReturnType<typeof run>, key: GapStepKey) =>
  steps.find((s) => s.key === key)!.lockedReason;

/** Increment 268 (GAP2-7): the step order rule over `casework.gap-step-order`. */
describe('guardianship step order', () => {
  it('a document step: saved, with the supervisor, returned or approved', () => {
    expect(documentStepStatus('none', false)).toBe('not-started');
    expect(documentStepStatus('none', true)).toBe('in-progress');
    expect(documentStepStatus('submitted', true)).toBe('review');
    expect(documentStepStatus('returned', true)).toBe('returned');
    expect(documentStepStatus('approved', true)).toBe('approved');
  });

  it('the seven steps in order; only the application is open at the start', () => {
    const steps = run({});
    expect(steps.map((s) => s.key)).toEqual([...GAP_STEP_KEYS]);
    expect(steps.filter((s) => !s.locked).map((s) => s.key)).toEqual(['application']);
    expect(steps.filter((s) => s.available).map((s) => s.key)).toEqual([
      'application',
      'disclosure',
      'closing',
    ]);
  });

  it('the closing checklist waits for the approved disclosure checklist (the video message)', () => {
    expect(lock(run({ application: 'approved' }), 'closing')).toBe(
      'Complete the disclosure checklist first.',
    );
    expect(lock(run({ application: 'approved', disclosure: 'review' }), 'closing')).toBe(
      'Complete the disclosure checklist first.',
    );
    expect(lock(run({ application: 'approved', disclosure: 'approved' }), 'closing')).toBeNull();
  });

  it('a missing step passes the wait on: the disclosure waits for the application', () => {
    expect(lock(run({ application: 'in-progress' }), 'disclosure')).toBe('Complete the application first.');
    expect(lock(run({ application: 'approved' }), 'disclosure')).toBeNull();
    // Annual review and suspension wait for the saved closing checklist while the rate is missing.
    const saved = run({ application: 'approved', disclosure: 'approved', closing: 'saved' });
    expect(lock(saved, 'annual-review')).toBeNull();
    expect(lock(run({ application: 'approved', disclosure: 'approved' }), 'suspension')).toBe(
      'Save the closing checklist first.',
    );
  });

  it('once the agreement step exists, the disclosure waits for the approved agreement', () => {
    const steps = run({ application: 'approved', agreement: 'review' }, [
      'subsidy-rate',
      'annual-review',
      'suspension',
    ]);
    expect(lock(steps, 'agreement')).toBeNull();
    expect(lock(steps, 'disclosure')).toBe('Complete the agreement first.');
  });
});
