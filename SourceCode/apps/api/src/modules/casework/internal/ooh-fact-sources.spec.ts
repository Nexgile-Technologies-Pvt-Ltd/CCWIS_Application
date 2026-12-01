import { describe, expect, it } from 'vitest';
import { factMatches, providesAny, type OohFactSource } from './ooh-fact-port.js';
import { OohFactSources, serviceLogFactDay, socialHistoryChild } from './ooh-fact-sources.js';

const source = (key: string, facts: string[]): OohFactSource => ({
  key,
  provides: providesAny(facts),
  collect: () => Promise.resolve([]),
});

describe('out-of-home fact sources (increment 233)', () => {
  it('registers each source once, in order', () => {
    const registry = new OohFactSources();
    registry.register(source('court', ['court.petition']));
    registry.register(source('case-plan', ['case-plan']));
    expect(registry.all().map((s) => s.key)).toEqual(['court', 'case-plan']);
    expect(() => registry.register(source('court', []))).toThrow(/registered twice/);
  });

  it('matches a key and its sub-keys only', () => {
    expect(factMatches('court.hearing-held', 'court.hearing-held')).toBe(true);
    expect(factMatches('court.hearing-held', 'court.hearing-held.adjudicatory')).toBe(true);
    expect(factMatches('court.hearing', 'court.hearing-held')).toBe(false);
    expect(providesAny(['assessment'])('assessment.cans-ohp')).toBe(true);
    expect(providesAny(['assessment'])('assessments.x')).toBe(false);
  });

  /** Demo validation of video 15 (OOH-37, B15): the social history item ticks per child. */
  it('reads the child of a social history record from its answer', () => {
    const scope = { childPersonIds: ['SYN-a', 'SYN-b'] };
    expect(socialHistoryChild({ child: 'SYN-b', placement: 'x' }, scope)).toBe('SYN-b');
    expect(socialHistoryChild({ child: 'SYN-other' }, scope)).toBeNull();
    expect(socialHistoryChild({ placement: 'a record from before the per-child form' }, scope)).toBeNull();
  });

  /** B15 "Service log (payments)": a service referred today counts today, not from its estimated start. */
  it('dates a service log entry by its actual start, else the referral day, else the estimated start', () => {
    expect(
      serviceLogFactDay({ actualStart: '2026-11-03', referredOn: '2026-11-01', plannedStart: '2026-11-07' }),
    ).toBe('2026-11-03');
    expect(
      serviceLogFactDay({ actualStart: null, referredOn: '2026-11-01', plannedStart: '2026-11-07' }),
    ).toBe('2026-11-01');
    expect(serviceLogFactDay({ actualStart: null, referredOn: null, plannedStart: '2026-11-07' })).toBe(
      '2026-11-07',
    );
  });
});
