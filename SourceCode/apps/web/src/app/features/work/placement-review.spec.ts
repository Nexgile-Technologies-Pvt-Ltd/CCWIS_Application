// placement-review.ts imports the design system's Angular barrel: load the JIT compiler first.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { type PlacementReviewView, reviewFields, reviewProblem } from './placement-review';

const view: PlacementReviewView = {
  id: 'pl1',
  childName: 'Avery Testcase',
  type: 'placement',
  status: 'submitted',
  statusLabel: 'Sent for approval',
  provider: {
    externalId: 'SYN-PRV-002',
    name: 'SYN Foster Home Oak',
    organizationName: 'SYN Family Services',
    address: '3 SYN Avenue, Demo City',
    phone: '555-0100',
    primaryWorker: 'SYN Licensing Worker',
    programName: 'SYN Resource Program',
  },
  referralSentOn: '2026-10-01',
  description: null,
  startAt: '2026-10-01T14:30:00.000Z',
  endAt: null,
  outsideJurisdiction: true,
  location: 'out-of-state',
  jurisdiction: 'SYN State',
  relationshipToChild: 'non-relative',
  structure: 'regular-foster-care',
  responseAccepted: 'yes',
  declineReason: null,
  rateCategory: { category: 'basic', label: 'Basic board rate', period: 'day' },
  comments: 'SYN: accepted by phone.',
  justification: 'SYN: the closest licensed home to school.',
  exceptionReason: null,
  exit: null,
  voidReason: null,
};

/** Increment 243 (spec part B, B6 "Supervisor review fields"). */
describe('placement review fields', () => {
  it('lists the B6 review fields in the video order', () => {
    const fields = reviewFields(view, (_t, k) => `[${k}]`);
    expect(fields.map(([l]) => l).slice(0, 14)).toEqual([
      'Type',
      'Provider information',
      'Referral sent date',
      'Description',
      'Start date',
      'Outside jurisdiction',
      'Relationship to child',
      'Placement structure',
      'Response accepted',
      'Reason for decline',
      'Rate category',
      'Program name',
      'Comments',
      'Approval status',
    ]);
    const value = (l: string) => fields.find(([x]) => x === l)?.[1];
    expect(value('Type')).toBe('Placement');
    expect(value('Outside jurisdiction')).toBe('Yes: [out-of-state], SYN State');
    expect(value('Description')).toBe('Not recorded');
    expect(value('Program name')).toBe('SYN Resource Program');
    expect(value('Provider information')).toContain('Provider ID SYN-PRV-002');
  });

  it('adds the pending exit to the review of an exit', () => {
    const exit = reviewFields(
      {
        ...view,
        type: 'exit',
        exit: { at: view.startAt, type: 'temporary', reason: 'move', comments: null },
      },
      (_t, k) => k,
    );
    expect(exit.find(([l]) => l === 'Type')?.[1]).toBe('Placement exit');
    expect(exit.map(([l]) => l)).toContain('Exit reason');
  });

  it('shows the exit luggage answer and the least restrictive explanation (increment 266)', () => {
    const exit = reviewFields(
      {
        ...view,
        type: 'exit',
        exit: {
          at: view.startAt,
          type: 'permanently-leaving',
          reason: 'custody-guardianship-relative',
          comments: null,
          luggage: { had: 'yes', comments: 'SYN: two bags' },
          justification: 'SYN: relative home',
        },
      },
      (_t, k) => k,
    );
    const value = (l: string) => exit.find(([x]) => x === l)?.[1];
    expect(value('Did the child have luggage before their removal was exited?')).toBe('Yes');
    expect(value('Luggage comments')).toBe('SYN: two bags');
    expect(value('Least restrictive placement (at exit)')).toBe('SYN: relative home');
    expect(value('Exit comments')).toBe('Not recorded');
  });

  it('requires the supervisor comment for either decision', () => {
    expect(reviewProblem('  ')).toBe('Please enter Supervisor Comment/Reason.');
    expect(reviewProblem('SYN: checked the home study.')).toBe('');
  });
});
