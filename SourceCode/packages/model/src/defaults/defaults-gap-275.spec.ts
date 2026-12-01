import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

/** Increment 275: a denied early end keeps the rate period approved with the end in force. */
describe('increment 275 subsidy rate workflow', () => {
  it('lets the case supervisor deny an early end back to approved', () => {
    const w = PRODUCT_DEFAULTS.workflows.find((x) => x.key === 'finance.subsidy-rate')!;
    expect(w.transitions.find((t) => t.action === 'deny-end-early')).toMatchObject({
      from: ['review'],
      to: 'approved',
      roles: ['casework.case.approve'],
    });
  });
});
