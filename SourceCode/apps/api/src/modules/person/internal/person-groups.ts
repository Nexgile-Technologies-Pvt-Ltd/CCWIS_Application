/** Increment 213 (C-1.2): the groups of the persons section, in tab order. */
export const PERSON_GROUPS = ['household', 'others', 'inactive', 'collateral'] as const;
export type PersonGroupKey = (typeof PERSON_GROUPS)[number];

export interface GroupFacts {
  readonly roles: readonly string[];
  /** person-role: in-household or other; null when not recorded. */
  readonly personRole: string | null;
  /** The person has a person record (a person ID). */
  readonly hasPersonId: boolean;
  /** An open program assignment on this record today. */
  readonly active: boolean;
  /** Any program assignment on this record, open or ended. */
  readonly everAssigned: boolean;
}

/**
 * Which group of the persons section a person is in (increment 213, C-1.2; product owner,
 * 2026-11-04):
 *
 * - Active in household: an active program assignment and the in-household person role (a role not
 *   recorded counts as in household, as it did before);
 * - Active others: an active program assignment and the person role Other;
 * - Collateral: no program assignment on the record and no person ID, or one of the collateral
 *   roles (`person.collateral-roles`: foster parent, therapist, teacher and the like);
 * - Inactive: everyone else without an active program assignment (persons added at intake start
 *   here, and so does a client whose assignment ended).
 *
 * Before 213 a collateral role won over an active assignment; now an active assignment always
 * makes the person active.
 */
export function personGroup(p: GroupFacts, collateralRoles: readonly string[]): PersonGroupKey {
  if (p.active) return p.personRole === 'other' ? 'others' : 'household';
  if (!p.everAssigned && (!p.hasPersonId || p.roles.some((r) => collateralRoles.includes(r))))
    return 'collateral';
  return 'inactive';
}
