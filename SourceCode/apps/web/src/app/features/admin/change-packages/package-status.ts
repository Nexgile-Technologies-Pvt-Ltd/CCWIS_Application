/** The states of a change package (`ChangePackage['status']`). */
export type PackageStatus = 'draft' | 'submitted' | 'approved' | 'returned' | 'promoted' | 'rolled-back';

/**
 * Status labels in business language with a tone for the status chip. Increment 260: moved out of
 * `change-packages.api.ts` (which re-exports it) so the pure figures of the look kit can use it.
 */
export const STATUS: Record<
  PackageStatus,
  { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'error' }
> = {
  draft: { label: 'Draft', tone: 'neutral' },
  submitted: { label: 'Waiting for approval', tone: 'info' },
  returned: { label: 'Returned to author', tone: 'warning' },
  approved: { label: 'Approved, not yet live', tone: 'info' },
  promoted: { label: 'Live', tone: 'success' },
  'rolled-back': { label: 'Rolled back', tone: 'error' },
};
