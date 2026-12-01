import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import {
  assertCanReadCase,
  assertNotSealedCase,
  type CaseReader,
  type ServiceCaseContext,
} from '../../casework/casework.api.js';

/**
 * Who may read and record court information on a service case (PR1): the family worker and the
 * case supervisor record; they, casework oversight within its data scope and a user with an open read
 * grant (increment 75, Q63-2: a QA reviewer of a sampled case) read. Sealed and restricted cases follow
 * the shared case read rule (increment 135). Recording needs an open, unsealed case.
 */
export function assertCanRead(
  ctx: ServiceCaseContext,
  actor: CaseReader,
  caps: readonly string[],
  granted = false,
  investigator = false,
): void {
  assertCanReadCase(ctx, actor, caps, { granted, investigator });
}

export function assertCanRecord(ctx: ServiceCaseContext, userId: string, caps: readonly string[]): void {
  if (!caps.includes('court.record.use')) throw new ForbiddenError('You cannot record court information.');
  assertNotSealedCase(ctx);
  if (![ctx.familyWorkerId, ctx.supervisorId].includes(userId))
    throw new ForbiddenError('Only the family worker or supervisor of this case records court information.');
  if (ctx.status !== 'open') throw new InvalidTransitionError('The case is not open.');
}

export function assertMember(
  ctx: ServiceCaseContext,
  personId: string,
  role: 'child' | 'parent',
  field: string,
): void {
  const member = ctx.members.find((m) => m.personId === personId);
  if (!member || !member.roles.includes(role))
    throw new ValidationError(`Choose a ${role} who is a member of this case.`, [
      {
        field,
        code: role === 'child' ? 'NOT_A_CHILD' : 'NOT_A_PARENT',
        message: `Not a ${role} of this case`,
      },
    ]);
}

export function fieldError(field: string, code: string, message: string): ValidationError {
  return new ValidationError(message, [{ field, code, message }]);
}
