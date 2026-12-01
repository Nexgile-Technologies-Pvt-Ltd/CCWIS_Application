/** A person listed on Persons Involved (intake) or Persons (case). */
export interface GroupPerson {
  readonly personId: string;
  readonly name: string;
  readonly roles: readonly string[];
  /** person-role code: in-household or other; null when not recorded (shown in the household). */
  readonly personRole?: string | null | undefined;
}

export type PersonGroup = 'household' | 'others' | 'inactive' | 'collateral' | 'quick';

/**
 * Which group a person is in, where the server has not decided it (the intake; increment 213,
 * C-1.2, the same rules as the API's personGroup): an open program assignment makes the person
 * active (person role Other: Active others; otherwise Active in household); without one, a
 * collateral role makes a Collateral and everyone else is Inactive. Before 213 a collateral role
 * won over an open assignment.
 */
export function groupOf(
  p: GroupPerson,
  active: ReadonlySet<string>,
  collateralRoles: readonly string[],
): Exclude<PersonGroup, 'quick'> {
  if (active.has(p.personId)) return p.personRole === 'other' ? 'others' : 'household';
  if (p.roles.some((r) => collateralRoles.includes(r))) return 'collateral';
  return 'inactive';
}

/** Increment 213 (C-1.2): the quick person history activities, in words. */
export const QUICK_ACTIVITY_LABELS: Readonly<Record<string, string>> = {
  added: 'Added at intake',
  resolved: 'Added to persons involved',
  'removed-at-intake': 'Removed at intake',
  carried: 'Carried to the case',
  completed: 'Added to the case',
  'removal-requested': 'Removal requested',
  removed: 'Removed (approved)',
  'removal-rejected': 'Removal rejected',
};
