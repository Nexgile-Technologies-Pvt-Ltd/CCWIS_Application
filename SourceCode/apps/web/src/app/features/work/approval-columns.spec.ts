// approval-columns.ts imports the design system's Angular barrel: load the JIT compiler first.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import type { ApprovalRow } from '../../core/api/ccwis-api';
import { assessmentInboxColumns, fastDecision, fastDecisionIcon } from './approval-columns';

const NOW = Date.parse('2026-11-04T10:00:00Z');
const row = (over: Partial<ApprovalRow> = {}): ApprovalRow => ({
  id: 'SYN-a',
  version: 0,
  kind: 'casework.assessment',
  title: 'Family Risk Assessment · SYN-26-00001',
  summary: 'Result: very-high',
  submittedAt: '2026-11-04T04:40:00Z',
  dueAt: null,
  ownSubmission: false,
  link: '/app/casework/cases/SYN-case?assessment=SYN-a',
  ...over,
});
const within = (by: string) => ({ hours: 24, reason: 'High or very high risk level', by });

describe('the 24 hour approval column (increment 202, A-12)', () => {
  it('says the time left, or how late, with the reason, in words', () => {
    expect(fastDecision(row({ within: within('2026-11-05T04:40:00Z') }), NOW)).toBe(
      'Yes, 18 h 40 min left: High or very high risk level',
    );
    expect(fastDecision(row({ within: within('2026-11-04T08:00:00Z') }), NOW)).toBe(
      'Yes, overdue by 2 h: High or very high risk level',
    );
    expect(fastDecision(row({ within: within('2026-11-04T10:30:00Z') }), NOW)).toBe(
      'Yes, 30 min left: High or very high risk level',
    );
    expect(fastDecision(row({ within: null }), NOW)).toBe('No');
    expect(fastDecision(row(), NOW)).toBe('No');
  });

  it('adds a decorative icon only to a flagged row', () => {
    expect(fastDecisionIcon(row({ within: within('2026-11-05T04:40:00Z') }), NOW)).toBe('alarm');
    expect(fastDecisionIcon(row({ within: within('2026-11-04T08:00:00Z') }), NOW)).toBe('error');
    expect(fastDecisionIcon(row(), NOW)).toBeNull();
  });

  it('links the case number to the instance (no link when the API gives none) and sorts flagged first', () => {
    const cols = assessmentInboxColumns(() => NOW);
    const caseCol = cols.find((c) => c.key === 'case')!;
    expect(caseCol.link!(row())).toBe('/app/casework/cases/SYN-case?assessment=SYN-a');
    expect(caseCol.link!(row({ link: '' }))).toBe('');
    const flag = cols.find((c) => c.key === 'h24')!;
    expect(flag.label).toBe('24 hour approval');
    expect(Number(flag.sortValue!(row({ within: within('2026-11-05T04:40:00Z') })))).toBeLessThan(
      Number(flag.sortValue!(row())),
    );
  });
});
