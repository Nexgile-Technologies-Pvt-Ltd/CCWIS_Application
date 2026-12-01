/** Increment 199: the pure layout rules (unit-tested without Angular). */

/**
 * Whether the right rail is open: a choice made at a narrow width (`override`) wins; on wide screens
 * the user's remembered choice (`pref`, open by default); below 80rem collapsed, except on phones,
 * where it stacks under the summary as before (open).
 */
export function railOpen(state: {
  override: boolean | null;
  wide: boolean;
  phone: boolean;
  pref: boolean | null;
}): boolean {
  if (state.override !== null) return state.override;
  if (state.wide) return state.pref ?? true;
  return state.phone;
}
