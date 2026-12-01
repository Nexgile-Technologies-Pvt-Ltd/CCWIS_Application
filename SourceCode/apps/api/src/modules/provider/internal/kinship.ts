import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** Which provider types are kinship homes (increment 67, Q56-1): a decision table, not code. */
export const KINSHIP_TABLE = 'provider.kinship';

export async function kinTypes(
  defs: DefinitionReader,
  tx: Tx,
  types: readonly string[],
): Promise<Set<string>> {
  const kin = new Set<string>();
  for (const type of new Set(types))
    if ((await defs.decide(tx, KINSHIP_TABLE, { type })).outputs[0]?.['kin'] === true) kin.add(type);
  return kin;
}
