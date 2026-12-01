import { describe, expect, it } from 'vitest';
import {
  ADOPTION_SIGNERS,
  blankTerms,
  newTerms,
  subsidyMenu,
  subsidyStatus,
  subsidyTab,
  subsidyTabRoute,
  yesNo,
} from './adoption-subsidy';

/** Increment 282 (ADP3-23…3-42): the adoption subsidy stop's tabs, words and signers. */
describe('adoption subsidy stop', () => {
  it('three tabs in the video order, each with an icon; the agreement is ticked once approved', () => {
    const items = subsidyMenu('approved')[0]!.items;
    expect(items.map((i) => i.label)).toEqual(['Subsidy agreement', 'Subsidy rates', 'Subsidy downloads']);
    expect(items.every((i) => Boolean(i.icon))).toBe(true);
    expect(items[0]!.marks).toEqual({ done: true });
    expect(subsidyMenu(null)[0]!.items[0]!.marks).toEqual({ state: 'not-started' });
  });

  it('routes to a tab; an unknown tab is the agreement', () => {
    expect(subsidyTabRoute('c1', 'a1', 'rates')).toEqual([
      '/app/casework/cases',
      'c1',
      'adoption',
      'a1',
      'adoption-subsidy',
      'rates',
    ]);
    expect(subsidyTab('rates')).toBe('rates');
    expect(subsidyTab('')).toBe('agreement');
    expect(subsidyTab('other')).toBe('agreement');
  });

  it('the approval status in the video words; adoptive parent 1 and the director sign', () => {
    expect(['incomplete', 'review', 'approved', 'denied'].map(subsidyStatus)).toEqual([
      'Incomplete',
      'Review',
      'Approved',
      'Rejected',
    ]);
    expect(subsidyStatus(null)).toBe('Not started');
    expect(ADOPTION_SIGNERS.filter((s) => s.required).map((s) => s.key)).toEqual(['signer1', 'director']);
    expect(blankTerms()).toMatchObject({ placedBy: null, singleParent: false, startOn: null });
    expect([true, false, null].map(yesNo)).toEqual(['Yes', 'No', 'Not answered']);
  });

  it('a new agreement starts with the first payment day and the provider the form shows (increment 287)', () => {
    expect(newTerms({ startOn: '2026-11-04', provider: { id: 'SYN-prv-1' } })).toEqual({
      ...blankTerms(),
      startOn: '2026-11-04',
      provider1RefId: 'SYN-prv-1',
    });
    expect(newTerms({ startOn: '2026-11-04', provider: null }).provider1RefId).toBeNull();
  });
});
