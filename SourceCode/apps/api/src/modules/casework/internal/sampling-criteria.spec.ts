import { describe, expect, it } from 'vitest';
import { matchesSampling, type SamplingRow } from './sampling-criteria.js';

const row = (over: Partial<SamplingRow> = {}): SamplingRow => ({
  caseType: 'in-home',
  status: 'open',
  programArea: 'in-home-services',
  orgUnitId: 'unit-a',
  openedAt: new Date('2026-03-01T12:00:00Z'),
  closedAt: null,
  ...over,
});

describe('QA sampling criteria (increment 163)', () => {
  it('filters by case type, program area and team', () => {
    const base = { caseTypes: [], status: 'any' as const };
    expect(matchesSampling(row(), { ...base, programAreas: ['adoption'] })).toBe(false);
    expect(matchesSampling(row(), { ...base, programAreas: ['in-home-services'] })).toBe(true);
    expect(matchesSampling(row(), { ...base, orgUnitIds: ['unit-b'] })).toBe(false);
    expect(matchesSampling(row({ orgUnitId: null }), { ...base, orgUnitIds: ['unit-a'] })).toBe(false);
    expect(matchesSampling(row(), { ...base, caseTypes: ['adoption'] })).toBe(false);
  });

  it('keeps cases open at some time in the period under review', () => {
    const period = {
      caseTypes: [],
      status: 'any' as const,
      periodFrom: '2026-04-01',
      periodTo: '2026-09-30',
    };
    expect(matchesSampling(row(), period)).toBe(true);
    expect(matchesSampling(row({ openedAt: new Date('2026-10-02T00:00:00Z') }), period)).toBe(false);
    expect(
      matchesSampling(row({ status: 'closed', closedAt: new Date('2026-03-15T00:00:00Z') }), period),
    ).toBe(false);
  });

  it('closed cases in a period are those closed within it', () => {
    const closed = {
      caseTypes: [],
      status: 'closed' as const,
      periodFrom: '2026-04-01',
      periodTo: '2026-09-30',
    };
    expect(matchesSampling(row(), closed)).toBe(false);
    expect(
      matchesSampling(row({ status: 'closed', closedAt: new Date('2026-05-01T00:00:00Z') }), closed),
    ).toBe(true);
    expect(
      matchesSampling(row({ status: 'closed', closedAt: new Date('2026-10-05T00:00:00Z') }), closed),
    ).toBe(false);
  });
});
