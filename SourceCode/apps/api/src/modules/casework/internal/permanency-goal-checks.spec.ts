import { describe, expect, it } from 'vitest';
import { goalsRecorded } from './permanency-goal-checks.js';

/** OOH-34 (B10): APPLA only for youth 14 and over, as the primary OR the concurrent goal. */
describe('the permanency plan goals-recorded guard', () => {
  const any = { minAge: 0 };
  const appla = { minAge: 14 };

  it('needs a concurrent goal different from the primary goal', () => {
    expect(
      goalsRecorded(
        { primaryGoal: 'reunification', concurrentGoal: null },
        { primary: any, concurrent: null },
        6,
      ),
    ).toMatchObject({ met: false, tooYoung: null });
    expect(
      goalsRecorded(
        { primaryGoal: 'reunification', concurrentGoal: 'reunification' },
        { primary: any, concurrent: any },
        6,
      ),
    ).toMatchObject({ met: false });
    expect(
      goalsRecorded(
        { primaryGoal: 'reunification', concurrentGoal: 'adoption' },
        { primary: any, concurrent: any },
        6,
      ),
    ).toMatchObject({ met: true, tooYoung: null });
  });

  it('blocks a primary goal the child is too young for', () => {
    expect(
      goalsRecorded(
        { primaryGoal: 'appla', concurrentGoal: 'adoption' },
        { primary: appla, concurrent: any },
        13,
      ),
    ).toEqual({ met: false, tooYoung: { goal: 'primary', minAge: 14 } });
    expect(
      goalsRecorded(
        { primaryGoal: 'appla', concurrentGoal: 'adoption' },
        { primary: appla, concurrent: any },
        14,
      ),
    ).toMatchObject({ met: true });
  });

  it('blocks a concurrent goal the child is too young for', () => {
    expect(
      goalsRecorded(
        { primaryGoal: 'reunification', concurrentGoal: 'appla' },
        { primary: any, concurrent: appla },
        13,
      ),
    ).toEqual({ met: false, tooYoung: { goal: 'concurrent', minAge: 14 } });
    expect(
      goalsRecorded(
        { primaryGoal: 'reunification', concurrentGoal: 'appla' },
        { primary: any, concurrent: appla },
        15,
      ),
    ).toMatchObject({ met: true });
  });

  it('treats an unknown age as too young for an age-limited goal', () => {
    expect(
      goalsRecorded(
        { primaryGoal: 'reunification', concurrentGoal: 'appla' },
        { primary: any, concurrent: appla },
        null,
      ),
    ).toMatchObject({ met: false, tooYoung: { goal: 'concurrent' } });
  });
});
