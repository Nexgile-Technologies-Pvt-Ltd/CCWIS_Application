import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ServiceCaseContext } from '../../casework/casework.api.js';
import { assertMember, fieldError } from './court.access.js';

const name = z.string().trim().max(200).optional();

/**
 * Increment 189 (ADP-9; img8, S-ADP r52-53, MAP r643-650): the CJAMS Petition Details beyond the
 * product's petition: the child's attorney, the LDSS (agency) attorney and the witness. The Court
 * Petition ID is the docket number. A petition for several children shares a `groupId`.
 */
export const PetitionDetailsBody = z
  .object({ childAttorney: name, ldssAttorney: name, witness: name })
  .strict();
export type PetitionDetails = z.infer<typeof PetitionDetailsBody>;

/** The stored details: trimmed names, empty ones left out, and the group of a multi-child petition. */
export function petitionDetails(
  input: PetitionDetails | undefined,
  grouped: boolean,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input ?? {})) if (typeof v === 'string' && v.trim()) out[k] = v.trim();
  if (grouped) out['groupId'] = randomUUID();
  return out;
}

/**
 * The children a petition is for (each a child on the case), and the other clients named on it
 * (any people on the case, not one of those children).
 */
export function petitionChildren(
  ctx: ServiceCaseContext,
  input: {
    childPersonId: string;
    childPersonIds?: readonly string[] | undefined;
    otherClientPersonIds?: readonly string[] | undefined;
  },
): string[] {
  const children = [...new Set(input.childPersonIds?.length ? input.childPersonIds : [input.childPersonId])];
  for (const id of children) assertMember(ctx, id, 'child', 'childPersonIds');
  for (const id of input.otherClientPersonIds ?? []) {
    if (!ctx.members.some((m) => m.personId === id))
      throw fieldError('otherClientPersonIds', 'NOT_ON_CASE', 'Choose other clients who are on this case.');
    if (children.includes(id))
      throw fieldError(
        'otherClientPersonIds',
        'IS_PETITION_CHILD',
        'A child the petition is for is not also another client.',
      );
  }
  return children;
}
