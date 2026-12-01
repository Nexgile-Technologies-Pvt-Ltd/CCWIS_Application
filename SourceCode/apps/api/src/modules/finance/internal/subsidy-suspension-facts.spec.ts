import { describe, expect, it } from 'vitest';
import {
  isSuspensionChange,
  type SuspensionFact,
  suspensionEditable,
  suspensionRail,
  suspensionStepStatus,
  suspensionViolations,
} from './subsidy-suspension-facts.js';

const s = (o: Partial<SuspensionFact>): SuspensionFact => ({
  id: 'SYN-s1',
  status: 'approved',
  source: 'system',
  fromOn: '2025-09-03',
  toOn: null,
  approvedFromOn: '2025-09-03',
  approvedToOn: null,
  ...o,
});
const base = {
  id: null,
  fromOn: '2025-08-04',
  toOn: null,
  agreementStartOn: '2025-01-29',
  agreementEndOn: '2037-03-02',
  lastPlacement: null,
  others: [],
};
const codes = (input: Parameters<typeof suspensionViolations>[0]) =>
  suspensionViolations(input).map((v) => v.code);

describe('increment 278 suspension facts', () => {
  it('an approved suspension may change until it has an approved end; one in review may not (GAP4-9, GAP4-36)', () => {
    expect(suspensionEditable(s({}))).toBe(true);
    expect(suspensionEditable(s({ status: 'denied', approvedFromOn: null }))).toBe(true);
    expect(suspensionEditable(s({ status: 'review' }))).toBe(false);
    expect(suspensionEditable(s({ toOn: '2025-10-06', approvedToOn: '2025-10-06' }))).toBe(false);
  });

  it('a change of an approved suspension is told apart from a new one', () => {
    expect(isSuspensionChange(s({ status: 'review' }))).toBe(true);
    expect(isSuspensionChange(s({ status: 'review', approvedFromOn: null }))).toBe(false);
  });

  it('the step: review while one waits, approved once one is approved', () => {
    expect(suspensionStepStatus([])).toBe('not-started');
    expect(suspensionStepStatus([s({}), s({ status: 'review' })])).toBe('review');
    expect(suspensionStepStatus([s({})])).toBe('approved');
    expect(suspensionStepStatus([s({ status: 'denied' })])).toBe('returned');
  });

  it('dates-valid: end on or after the start and the placement exit (GAP4-33)', () => {
    expect(codes({ ...base, toOn: '2025-08-03' })).toEqual(['suspension-end-before-start']);
    const exited = { startOn: '2025-08-04', exitOn: '2025-10-06' };
    expect(codes({ ...base, toOn: '2025-10-05', lastPlacement: exited })).toEqual([
      'suspension-end-before-exit',
    ]);
    expect(codes({ ...base, toOn: '2025-10-06', lastPlacement: exited })).toEqual([]);
    // An exit before the suspension started does not bind its end.
    expect(
      codes({ ...base, toOn: '2025-08-10', lastPlacement: { startOn: '2025-03-01', exitOn: '2025-04-01' } }),
    ).toEqual([]);
  });

  it('refuses an end while the child is still placed out of home, and a start outside the agreement', () => {
    expect(
      codes({ ...base, toOn: '2025-10-06', lastPlacement: { startOn: '2025-08-04', exitOn: null } }),
    ).toEqual(['suspension-child-in-care']);
    expect(codes({ ...base, lastPlacement: { startOn: '2025-08-04', exitOn: null } })).toEqual([]);
    expect(codes({ ...base, fromOn: '2025-01-01' })).toEqual(['suspension-outside-agreement']);
  });

  it('refuses dates that overlap another suspension that is not denied', () => {
    const open = s({ id: 'SYN-s2', fromOn: '2025-08-04' });
    expect(codes({ ...base, fromOn: '2025-12-01', others: [open] })).toEqual(['suspension-overlap']);
    expect(codes({ ...base, fromOn: '2025-12-01', others: [{ ...open, status: 'denied' }] })).toEqual([]);
    expect(codes({ ...base, fromOn: '2025-12-01', others: [{ ...open, toOn: '2025-10-06' }] })).toEqual([]);
    // The suspension itself is not another one.
    expect(codes({ ...base, id: 'SYN-s2', others: [open] })).toEqual([]);
  });

  it('the rail: paused now with the days, from a later day, and the change waiting (Q11)', () => {
    const now = suspensionRail('2025-08-13', [s({ approvedFromOn: '2025-08-04', fromOn: '2025-08-04' })]);
    expect(now.active).toEqual({ id: 'SYN-s1', fromOn: '2025-08-04', toOn: null, days: 10 });
    expect(now.pending).toBeNull();
    const later = suspensionRail('2025-08-13', [s({ status: 'review', fromOn: '2025-08-04' })]);
    // The requested start is not in force until approved: payments pause from the approved start.
    expect(later.active).toBeNull();
    expect(later.upcoming).toEqual({ id: 'SYN-s1', fromOn: '2025-09-03' });
    expect(later.pending).toMatchObject({ fromOn: '2025-08-04', change: true });
    const ended = suspensionRail('2025-11-01', [
      s({
        fromOn: '2025-08-04',
        approvedFromOn: '2025-08-04',
        toOn: '2025-10-06',
        approvedToOn: '2025-10-06',
      }),
    ]);
    expect(ended).toEqual({ active: null, upcoming: null, pending: null });
  });
});
