/**
 * The approval inbox's summary lines for permanency plans, placements and living arrangements, in
 * the code tables' labels rather than their keys (found by the guardianship and adoption live
 * walks: the queue showed "guardianship-relative (concurrent guardianship-non-relative)"). A code
 * the tenant's table no longer holds falls back to its key.
 */
export type LabelOf = (table: string, key: string) => Promise<string | null>;

const shown = async (label: LabelOf, table: string, key: string) => (await label(table, key)) ?? key;

/** "Guardianship by a relative (concurrent Guardianship by a non-relative)". */
export async function permanencyPlanSummary(
  label: LabelOf,
  plan: { readonly primaryGoal: string; readonly concurrentGoal: string | null },
): Promise<string> {
  const { primaryGoal, concurrentGoal } = plan;
  const concurrent = concurrentGoal ? await shown(label, 'permanency-goal', concurrentGoal) : 'none';
  return `${await shown(label, 'permanency-goal', primaryGoal)} (concurrent ${concurrent})`;
}

/** The placement setting's label ("Foster family home, non-relative"). */
export const placementSettingLabel = (label: LabelOf, setting: string): Promise<string> =>
  shown(label, 'placement-setting', setting);

/** The living arrangement type's label. */
export const livingArrangementLabel = (label: LabelOf, type: string): Promise<string> =>
  shown(label, 'living-arrangement-type', type);
