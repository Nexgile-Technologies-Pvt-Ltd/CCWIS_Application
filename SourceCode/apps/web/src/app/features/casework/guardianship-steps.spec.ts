// The inbox helpers import the design system's Angular barrel: load the JIT compiler first.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import type { GapStep } from '../../core/api/guardianship-types';
import { approvalKpis } from '../work/approval-queue';
import { inInboxTab, INBOX_TABS, TAB_COLUMNS } from '../work/approval-columns';
import type { ApprovalRow } from '../../core/api/ccwis-api';
import { gapStepRoute, isGapStep, stepDone, stepStatusText } from './guardianship-steps';

const step = (over: Partial<GapStep>): GapStep => ({
  key: 'closing',
  order: 4,
  label: 'Closing checklist',
  status: 'not-started',
  available: true,
  locked: false,
  lockedReason: null,
  ...over,
});

/** Increment 268: the planning page's step helpers and the inbox group. */
describe('guardianship planning steps', () => {
  it('a step that waits says Locked until it holds work; otherwise its status in words', () => {
    expect(stepStatusText(step({ locked: true }))).toEqual({ text: 'Locked', tone: 'neutral' });
    expect(stepStatusText(step({ status: 'review', locked: true }))).toEqual({
      text: 'Waiting for the supervisor',
      tone: 'info',
    });
    expect(stepStatusText(step({ status: 'approved' }))).toEqual({ text: 'Approved', tone: 'success' });
    expect(stepStatusText(step({ status: 'not-available', available: false, locked: true }))).toEqual({
      text: 'Not yet available',
      tone: 'neutral',
    });
    expect(stepDone(step({ status: 'saved' }))).toBe(true);
    expect(stepDone(step({ status: 'returned' }))).toBe(false);
  });

  it('routes each step under the case', () => {
    expect(gapStepRoute('SYN-case', 'SYN-g', 'disclosure')).toEqual([
      '/app/casework/cases',
      'SYN-case',
      'guardianship',
      'SYN-g',
      'disclosure',
    ]);
    expect(isGapStep('subsidy-rate')).toBe(true);
    expect(isGapStep('elsewhere')).toBe(false);
  });

  it('the inbox has a Guardianship and adoption tab with the case columns', () => {
    const row = { group: 'guardianship-adoption', kind: 'casework.gap-application' } as ApprovalRow;
    expect(INBOX_TABS.map(([k]) => k)).toContain('guardianship-adoption');
    expect(inInboxTab('guardianship-adoption', row)).toBe(true);
    expect(inInboxTab('case', row)).toBe(false);
    expect(TAB_COLUMNS['guardianship-adoption'].set).toBe('case');
    expect(approvalKpis([row], Date.now()).find((t) => t.key === 'guardianship-adoption')).toMatchObject({
      label: 'Guardianship and adoption',
      value: 1,
    });
  });
});
