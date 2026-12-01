import type { ApprovalTrailRow } from '../../core/api/approval-trail-types';

/**
 * Increment 231 (OOH-D-32): a synthetic placement's approval trail for the design-system example:
 * returned with a reason, sent again, approved; then an exit waiting for approval.
 */
export const EXAMPLE_APPROVAL_TRAIL: readonly ApprovalTrailRow[] = [
  {
    id: 'SYN-TRAIL-1',
    kind: 'casework.placement',
    title: 'Placement · SYN-SC-26-00231',
    status: 'returned',
    requestedAt: '2026-11-02T14:05:00Z',
    requestedByName: 'SYN Case Worker',
    assignedToName: 'SYN Supervisor',
    decidedAt: '2026-11-02T16:40:00Z',
    decidedByName: 'SYN Supervisor',
    justification: 'SYN: the relative home keeps the child with family and school.',
    note: 'SYN: add the provider phone and the school transport plan.',
  },
  {
    id: 'SYN-TRAIL-2',
    kind: 'casework.placement',
    title: 'Placement · SYN-SC-26-00231',
    status: 'approved',
    requestedAt: '2026-11-03T09:15:00Z',
    requestedByName: 'SYN Case Worker',
    assignedToName: 'SYN Supervisor',
    decidedAt: '2026-11-03T10:02:00Z',
    decidedByName: 'SYN Supervisor',
    justification: 'SYN: the relative home keeps the child with family and school.',
    note: 'SYN: approved.',
  },
  {
    id: 'SYN-TRAIL-3',
    kind: 'casework.placement-exit',
    title: 'Placement exit · SYN-SC-26-00231',
    status: 'pending',
    requestedAt: '2026-11-04T08:30:00Z',
    requestedByName: 'SYN Case Worker',
    assignedToName: null,
    decidedAt: null,
    decidedByName: null,
    justification: 'Placement from 2026-11-03',
    note: null,
  },
];

/** The synthetic placement id the loaded example asks the server about (refused outside the e2e mock). */
export const EXAMPLE_TRAIL_SUBJECT = '00000000-0000-4000-8000-000000000231';
