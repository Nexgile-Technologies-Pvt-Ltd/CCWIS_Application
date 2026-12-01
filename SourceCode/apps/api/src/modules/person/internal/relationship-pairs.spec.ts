import { describe, expect, it } from 'vitest';
import { latestPerPair } from './relationship-pairs.js';

const row = (id: string, personAId: string, personBId: string, at: string) => ({
  id,
  personAId,
  personBId,
  createdAt: new Date(at),
});

describe('CW-ASMT-003: one relationship per pair of people', () => {
  it('keeps every distinct pair once, whichever way round it was recorded', () => {
    const rows = [
      row('r1', 'mother', 'child', '2026-10-01T00:00:00Z'),
      row('r2', 'child', 'mother', '2026-10-05T00:00:00Z'),
      row('r3', 'father', 'child', '2026-10-02T00:00:00Z'),
    ];
    expect(latestPerPair(rows).map((r) => r.id)).toEqual(['r2', 'r3']);
  });

  it('keeps the latest of two rows recorded the same way round', () => {
    const rows = [row('new', 'a', 'b', '2026-11-01T00:00:00Z'), row('old', 'a', 'b', '2026-10-01T00:00:00Z')];
    expect(latestPerPair(rows).map((r) => r.id)).toEqual(['new']);
  });
});
