import { describe, expect, it } from 'vitest';
import type { CaseRow } from '../../core/api/ccwis-api';
import { caseFigures, latestEvent } from './case-list-figures';
import { assessmentFigures, assessmentTone } from './cps-assessment-figures';

const NOW = Date.parse('2026-11-05T15:00:00Z');
const row = (over: Partial<CaseRow>): CaseRow => ({
  id: 'SYN-C',
  caseNumber: 'CPS-26-00001',
  pathway: 'ir',
  caseLabel: 'Investigation',
  status: 'open',
  disposition: null,
  worker: 'SYN Case Worker',
  supervisor: 'SYN Case Supervisor',
  startedAt: '2026-10-01T10:00:00Z',
  focus: '',
  nextDue: null,
  ...over,
});

describe('CPS case list figures (increment 253)', () => {
  it('counts next steps due within a week, new cases and cases with no worker', () => {
    const rows = [
      row({ nextDue: { label: 'Face-to-face', dueAt: '2026-11-07T10:00:00Z' } }),
      row({ nextDue: { label: 'Face-to-face', dueAt: '2026-11-04T10:00:00Z' } }),
      row({ startedAt: '2026-11-01T10:00:00Z', worker: '' }),
    ];
    const f = Object.fromEntries(caseFigures(rows, NOW).map((t) => [t.key, t.value]));
    expect(f).toEqual({ soon: 1, new: 1, nw: 1 });
  });

  it('a list with every case assigned shows no worker as neutral', () => {
    expect(caseFigures([row({})], NOW).find((t) => t.key === 'nw')?.tone).toBe('neutral');
  });

  it("takes a case's latest dated event: completed, then accepted, then started", () => {
    expect(latestEvent(row({ completedAt: 'c', acceptedAt: 'a' }))).toEqual({ what: 'Completed', at: 'c' });
    expect(latestEvent(row({ acceptedAt: 'a' }))).toEqual({ what: 'Accepted', at: 'a' });
    expect(latestEvent(row({}))).toEqual({ what: 'Started', at: '2026-10-01T10:00:00Z' });
  });
});

describe('assessments on a CPS case by status (increment 253)', () => {
  const label = (s: string) => ({ draft: 'Draft', submitted: 'Review', approved: 'Approved' })[s] ?? s;
  it('counts each status from the case view', () => {
    const items = ['draft', 'submitted', 'submitted', 'returned', 'approved', 'completed'].map((status) => ({
      status,
    }));
    const f = Object.fromEntries(assessmentFigures(items, label).map((t) => [t.key, t.value]));
    expect(f).toEqual({ all: 6, draft: 1, submitted: 2, returned: 1, approved: 2 });
  });

  it('a returned assessment warns; none returned is neutral', () => {
    const tone = (items: { status: string }[]) =>
      assessmentFigures(items, label).find((t) => t.key === 'returned')?.tone;
    expect(tone([{ status: 'returned' }])).toBe('warning');
    expect(tone([])).toBe('neutral');
  });

  it('gives each status its pill tone, neutral when unknown', () => {
    expect(assessmentTone('approved')).toBe('success');
    expect(assessmentTone('submitted')).toBe('info');
    expect(assessmentTone('something-else')).toBe('neutral');
  });
});
