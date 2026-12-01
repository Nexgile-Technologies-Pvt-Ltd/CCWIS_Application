import { ForbiddenError } from '@ccwis/contracts';
import { canOversee, RESTRICTED_READ } from '../../../common/access-scope.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  CASE_SEALED_READ,
  type CaseReader,
  type CaseReadFacts,
  type ServiceCases,
} from '../../casework/casework.api.js';

/** The IV-E supervisor's oversight keys; each is limited to its data scope (increment 139). */
export const IVE_ASSIGN = 'eligibility.ive.assign';
export const IVE_APPROVE = 'eligibility.ive.approve';
const IVE_OVERSIGHT = [IVE_ASSIGN, IVE_APPROVE];

/**
 * Increment 139: who reads a IV-E determination, the case read rule (increment 135) with the
 * assigned specialist in the family worker's place. A sealed case needs `casework.sealed.read`; the
 * assigned specialist reads; a restricted case is then closed without `case.restricted.read`; then
 * the IV-E supervisor's assign / approve within the scope of each key, against the case's unit.
 */
export function iveReadRefusal(
  ctx: Pick<CaseReadFacts, 'orgUnitId' | 'sealed' | 'restricted'>,
  row: { readonly specialistId: string | null },
  actor: CaseReader,
  caps: readonly string[],
  oversight: readonly string[] = IVE_OVERSIGHT,
): string | null {
  if (ctx.sealed && !caps.includes(CASE_SEALED_READ)) return 'This case is sealed.';
  if (row.specialistId && row.specialistId === actor.userId) return null;
  if (ctx.restricted && !caps.includes(RESTRICTED_READ)) return 'This case is restricted.';
  if (canOversee(actor, caps, oversight, ctx.orgUnitId)) return null;
  return 'This determination is not assigned to you.';
}

/**
 * The IV-E supervisor assigns or decides only a determination whose case they may read and whose
 * unit is in the scope of that key (assign, approve).
 */
export async function assertIveOversight(
  cases: Pick<ServiceCases, 'readFacts'>,
  tx: Tx,
  row: { readonly caseId: string },
  caps: readonly string[],
  key: string,
): Promise<void> {
  const ctx = (await cases.readFacts(tx, [row.caseId])).get(row.caseId);
  const refusal = ctx ? iveReadRefusal(ctx, { specialistId: null }, tx.actor, caps, [key]) : null;
  if (refusal) throw new ForbiddenError(refusal);
}
