/**
 * The hearings of a petition are locked once a TPR order exists on it (reference rule, FD 07): the
 * termination record does not change and no new hearing is scheduled on that petition.
 *
 * Increment 287 (found by the adoption live walk, ADP2-? / ADP3-43…3-46): the TPR hearing's update
 * schedules the next hearing (the adoption hearing) on the same petition before the order is saved.
 * That later hearing is not part of the termination: the worker concludes it and records the
 * adoption decree on it. So the lock covers the hearings scheduled up to the last hearing that
 * carries a TPR order; a hearing scheduled after it stays open.
 *
 * `tprHearingsAt`: when the hearings with a TPR order were scheduled. `hearingAt`: the hearing to
 * check, or none for the petition itself (scheduling a new hearing).
 */
export function lockedByTpr(tprHearingsAt: readonly Date[], hearingAt?: Date): boolean {
  if (!tprHearingsAt.length) return false;
  if (!hearingAt) return true;
  return tprHearingsAt.some((at) => hearingAt.getTime() <= at.getTime());
}
