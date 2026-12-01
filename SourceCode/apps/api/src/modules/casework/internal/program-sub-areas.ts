import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/**
 * Increment 145: the sub areas a program area offers (`casework.program-sub-areas`, list order), or
 * null when the table lists none for it (any sub area is accepted, as before).
 */
export async function subAreasFor(
  tx: Tx,
  defs: DefinitionReader,
  programArea: string,
): Promise<string[] | null> {
  const listed = (await defs.decide(tx, 'casework.program-sub-areas', { programArea })).outputs[0]?.[
    'subProgramAreas'
  ];
  const values = typeof listed === 'string' ? listed.split(',').filter(Boolean) : [];
  return values.length ? values : null;
}

/** A sub area chosen at intake, kept only when the program area offers it (increment 145 defect fix). */
export async function listedSubArea(
  tx: Tx,
  defs: DefinitionReader,
  programArea: string,
  subProgramArea: string | undefined,
): Promise<string | undefined> {
  if (!subProgramArea) return undefined;
  const allowed = await subAreasFor(tx, defs, programArea);
  return !allowed || allowed.includes(subProgramArea) ? subProgramArea : undefined;
}
