import type { ApprovalTrailRow } from '../core/api/approval-trail-types';

/**
 * Increment 231 (OOH-D-32): the words and tones of an approval trail (framework-free, so the unit
 * tests cover them). The words carry the meaning; the pill tone only repeats it.
 */
export const TRAIL_STATUS: Readonly<Record<string, string>> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  returned: 'Returned to worker',
  cancelled: 'Cancelled',
};
const TONE: Readonly<Record<string, 'info' | 'success' | 'warning' | 'neutral'>> = {
  pending: 'info',
  approved: 'success',
  returned: 'warning',
  cancelled: 'neutral',
};

export const trailStatus = (status: string): string => TRAIL_STATUS[status] ?? status;
export const trailTone = (status: string): 'info' | 'success' | 'warning' | 'neutral' =>
  TONE[status] ?? 'neutral';

/** The message for a trail that could not be loaded: a refusal says so in words. */
export const trailError = (status: number): string =>
  status === 403
    ? 'You do not have access to the approval trail of this record.'
    : 'The approval trail could not be loaded. Try again, or contact support.';

/** What the Justification and Reason cells show ("—" for nothing). */
export const trailText = (r: ApprovalTrailRow, key: 'justification' | 'note'): string => r[key] || '—';
