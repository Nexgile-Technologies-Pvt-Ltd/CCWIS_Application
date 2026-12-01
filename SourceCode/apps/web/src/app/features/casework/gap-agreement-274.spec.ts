// The agreement components import the design system's Angular barrel: load the JIT compiler first.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
  AGREEMENT_SIGNERS,
  centsToDollars,
  dollarsToCents,
  SIGNATURE_MESSAGE,
} from './gap-agreement-form.component';
import { agreementStatus } from './gap-agreement-review.component';
import { GAP_STEP_COMPONENTS } from './gap-step-forms.component';

/** Increment 274 (GAP1-33…1-41, GAP2-6): the guardianship agreement step's helpers. */
describe('guardianship agreement step', () => {
  it('is registered on the planning page', () => {
    expect(GAP_STEP_COMPONENTS.agreement).toBeDefined();
  });

  it('three signers in the video order; guardian one and the director are required', () => {
    expect(AGREEMENT_SIGNERS.map((s) => [s.key, s.required])).toEqual([
      ['signer1', true],
      ['signer2', false],
      ['director', true],
    ]);
    expect(SIGNATURE_MESSAGE).toBe('Please add a signature.');
  });

  it('the cash assistance amount is typed in dollars and kept in cents', () => {
    expect(dollarsToCents('250')).toBe(25000);
    expect(dollarsToCents('250.5')).toBe(25050);
    expect(dollarsToCents(' ')).toBeNull();
    expect(centsToDollars(25000)).toBe('250');
    expect(centsToDollars(25050)).toBe('250.50');
    expect(centsToDollars(null)).toBe('');
  });

  it('statuses in words (Approved / Denied as the video says)', () => {
    expect(['incomplete', 'review', 'approved', 'denied', 'ended'].map(agreementStatus)).toEqual([
      'Incomplete',
      'Waiting for the supervisor',
      'Approved',
      'Denied',
      'Ended',
    ]);
  });
});
