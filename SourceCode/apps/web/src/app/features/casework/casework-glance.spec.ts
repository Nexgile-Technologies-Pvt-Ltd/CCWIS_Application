import { describe, expect, it } from 'vitest';
import { weekCounts } from './casework-glance';

const day = (iso: string) => iso.slice(0, 10);

describe('weekCounts (increment 254)', () => {
  it('counts the due dates of each working day, Monday to Friday, and marks today', () => {
    const days = weekCounts(
      ['2026-11-04T12:00:00Z', '2026-11-04T13:00:00Z', '2026-11-06T12:00:00Z', '2026-11-12T12:00:00Z'],
      '2026-11-02',
      '2026-11-05',
      day,
    );
    expect(days.map((d) => d.date)).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
    ]);
    expect(days.map((d) => d.count)).toEqual([0, 0, 2, 0, 1]);
    expect(days.filter((d) => d.today).map((d) => d.date)).toEqual(['2026-11-05']);
  });

  it('shows a week with nothing due as zeros, never inventing a figure', () => {
    expect(weekCounts([], '2026-11-09', '2026-11-05', day).every((d) => d.count === 0 && !d.today)).toBe(
      true,
    );
  });
});
