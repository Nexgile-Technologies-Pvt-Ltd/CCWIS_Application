import { describe, expect, it } from 'vitest';
import { answersFromProfile, openOn } from './removal-disabilities.js';

const today = '2026-11-05';
const row = (type: string, afcarsCondition: string | null, fromOn: string | null, toOn: string | null) => ({
  type,
  afcarsCondition,
  fromOn,
  toOn,
});

/** Increment 242 (B4): GET HISTORY reads the band's answers from the person's health records. */
describe('the disability band answers from the profile', () => {
  it('nothing recorded: nothing answered', () => {
    expect(answersFromProfile([], today)).toEqual({ diagnosed: null, conditions: {} });
  });

  it('an open condition is Yes, an ended one No; Select Disability', () => {
    expect(
      answersFromProfile(
        [
          row('condition', 'adhd', '2026-01-01', null),
          row('condition', 'hearing', '2025-01-01', '2025-06-01'),
          row('medication', null, '2026-01-01', null),
        ],
        today,
      ),
    ).toEqual({ diagnosed: 'select-disability', conditions: { adhd: 'yes', hearing: 'no' } });
  });

  it('an exam with no open condition: none of the conditions apply', () => {
    expect(
      answersFromProfile(
        [row('assessment', null, today, null), row('condition', 'adhd', '2026-01-01', today)],
        today,
      ),
    ).toEqual({ diagnosed: 'none-apply', conditions: { adhd: 'no' } });
  });

  it('a record ended today, or starting later, is not open', () => {
    expect(openOn({ fromOn: '2026-01-01', toOn: today }, today)).toBe(false);
    expect(openOn({ fromOn: '2026-12-01', toOn: null }, today)).toBe(false);
    expect(openOn({ fromOn: null, toOn: '2026-11-06' }, today)).toBe(true);
  });
});
