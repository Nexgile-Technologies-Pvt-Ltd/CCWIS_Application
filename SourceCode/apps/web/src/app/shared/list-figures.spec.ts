import { describe, expect, it } from 'vitest';
import { byStatus, dueWithin, inLastDays, pastDue, plural } from './list-figures';

const NOW = Date.parse('2026-11-03T15:00:00Z');
const rows = [
  { at: '2026-11-03T10:00:00Z' },
  { at: '2026-11-04T10:00:00Z' },
  { at: '2026-11-10T14:00:00Z' },
  { at: '2026-11-11T10:00:00Z' },
  { at: '2026-10-01T10:00:00Z' },
  { at: null },
];
const at = (r: { at: string | null }) => r.at;

describe('list figures (increment 197)', () => {
  it('counts what falls due in the next days, not what is past', () => {
    expect(dueWithin(rows, at, NOW, 7)).toBe(2);
  });

  it('counts what is past due', () => {
    expect(pastDue(rows, at, NOW)).toBe(2);
  });

  it('counts what happened in the last days', () => {
    expect(inLastDays(rows, at, NOW, 30)).toBe(1);
    expect(inLastDays(rows, at, NOW, 40)).toBe(2);
  });

  it('says one or many', () => {
    expect(plural(1, 'report')).toBe('1 report');
    expect(plural(3, 'report')).toBe('3 reports');
    expect(plural(2, 'child', 'children')).toBe('2 children');
  });
});

describe('donut by status (increment 224)', () => {
  it('counts rows by status, largest first, leaving out statuses with none', () => {
    const statuses = ['draft', 'screened-in', 'draft', 'screened-out', 'draft'];
    expect(byStatus(statuses, (r) => r)).toEqual([
      { key: 'draft', label: 'draft', count: 3 },
      { key: 'screened-in', label: 'screened-in', count: 1 },
      { key: 'screened-out', label: 'screened-out', count: 1 },
    ]);
    expect(byStatus([], (r: string) => r)).toEqual([]);
  });
});
