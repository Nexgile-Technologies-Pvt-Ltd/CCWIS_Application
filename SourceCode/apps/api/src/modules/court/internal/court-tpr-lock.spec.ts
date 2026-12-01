import { describe, expect, it } from 'vitest';
import { lockedByTpr } from './court-tpr-lock.js';

const at = (day: string) => new Date(`${day}T15:30:00Z`);

/** Increment 287 (found by the adoption live walk): what a TPR order locks on its petition. */
describe('lockedByTpr', () => {
  it('locks nothing without a TPR order', () => {
    expect(lockedByTpr([], at('2026-09-13'))).toBe(false);
    expect(lockedByTpr([])).toBe(false);
  });

  it('locks the petition for new hearings and the hearings up to the TPR hearing', () => {
    expect(lockedByTpr([at('2026-09-13')])).toBe(true);
    expect(lockedByTpr([at('2026-09-13')], at('2026-09-13'))).toBe(true);
    expect(lockedByTpr([at('2026-09-13')], at('2026-08-01'))).toBe(true);
  });

  it('leaves open the hearing scheduled after the TPR hearing (the adoption hearing, ADP3-43)', () => {
    expect(lockedByTpr([at('2026-09-13')], at('2026-11-02'))).toBe(false);
  });
});
