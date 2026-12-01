import { ValidationError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** Increment 143: the decision tables behind program assignments and active persons (PR5). */
export const PERSONS_START_ACTIVE_TABLE = 'casework.persons-start-active';
export const PROGRAM_SUB_AREAS_TABLE = 'person.program-sub-areas';
export const COLLATERAL_ROLES_TABLE = 'person.collateral-roles';

const list = (v: unknown): string[] =>
  String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Whether people on the record start with an open program assignment (CJAMS: CPS yes, service case no). */
export async function startsActive(tx: Tx, defs: DefinitionReader, recordType: string): Promise<boolean> {
  return (await defs.decide(tx, PERSONS_START_ACTIVE_TABLE, { recordType })).outputs[0]?.['active'] === true;
}

export interface SubAreaChoice {
  readonly subAreas: readonly string[];
  readonly disabled: readonly string[];
}

/** The sub program areas offered under a program area, and those shown but not selectable. */
export async function subAreasFor(
  tx: Tx,
  defs: DefinitionReader,
  programArea: string,
): Promise<SubAreaChoice> {
  const out = (await defs.decide(tx, PROGRAM_SUB_AREAS_TABLE, { programArea })).outputs[0];
  return { subAreas: list(out?.['subAreas']), disabled: list(out?.['disabled']) };
}

/**
 * CJAMS Add Program Assignment (video 3 f0071): the sub area is required when the area has any, must
 * belong to the chosen area and must not be one CJAMS greys out.
 */
export async function assertSubArea(
  tx: Tx,
  defs: DefinitionReader,
  programArea: string,
  subProgramArea: string | undefined,
): Promise<void> {
  const choice = await subAreasFor(tx, defs, programArea);
  const fail = (code: string, message: string) => {
    throw new ValidationError(message, [{ field: 'subProgramArea', code, message }]);
  };
  if (!subProgramArea) {
    if (choice.subAreas.length) fail('REQUIRED', 'Please select Program Sub Area.');
    return;
  }
  if (!choice.subAreas.includes(subProgramArea))
    fail('NOT_IN_AREA', 'Choose a sub program area listed under this program area.');
  if (choice.disabled.includes(subProgramArea))
    fail('INACTIVE', 'This sub program area is not available for new assignments.');
}

/** Increment 234: whether a worker may add or move a person into the area by hand (`person.program-area-entry`). */
export const PROGRAM_AREA_ENTRY_TABLE = 'person.program-area-entry';

export async function manualEntry(tx: Tx, defs: DefinitionReader, programArea: string): Promise<boolean> {
  return (await defs.decide(tx, PROGRAM_AREA_ENTRY_TABLE, { programArea })).outputs[0]?.['manual'] !== false;
}

/** Increment 234 (OOH-25): the Out of Home program is opened only by the system, on removal approval. */
export async function assertManualEntry(tx: Tx, defs: DefinitionReader, programArea: string): Promise<void> {
  if (await manualEntry(tx, defs, programArea)) return;
  const message = 'This program is assigned by the system and cannot be added by hand.';
  throw new ValidationError(message, [{ field: 'programArea', code: 'SYSTEM_ONLY', message }]);
}

/**
 * What the person screens need: sub areas per program area, the roles that make a person
 * collateral and (increment 234) the areas only the system assigns, which the screens leave out.
 */
export async function assignmentSettings(tx: Tx, defs: DefinitionReader, codes: CodeTableReader) {
  const subAreas: Record<string, SubAreaChoice> = {};
  const systemOnly: string[] = [];
  for (const area of await codes.keys(tx, 'program-area')) {
    subAreas[area] = await subAreasFor(tx, defs, area);
    if (!(await manualEntry(tx, defs, area))) systemOnly.push(area);
  }
  const collateral = (await defs.decide(tx, COLLATERAL_ROLES_TABLE, { setting: 'roles' })).outputs[0];
  return { subAreas, collateralRoles: list(collateral?.['roles']), systemOnly };
}

/** Increment 234 (spec part B §B5): the "Program Assignment Alert", word for word. */
export const OPEN_ASSIGNMENT_ALERT =
  'There is an already existing Program Assignment that has not ended. Would you like to continue to add Program Assignment?';

/**
 * Increment 234: a person's open assignments when another is added. One in the same area is refused
 * (move it instead); one in another area needs the worker's CONTINUE on the alert (`confirmOpen`).
 */
export function assertOpenBeside(
  open: readonly { programArea: string }[],
  programArea: string,
  confirmOpen: boolean,
): void {
  if (open.some((a) => a.programArea === programArea)) {
    const message = 'This person already has an open assignment in this program area; move it instead.';
    throw new ValidationError(message, [{ field: 'programArea', code: 'ALREADY_OPEN', message }]);
  }
  if (open.length && !confirmOpen)
    throw new ValidationError(OPEN_ASSIGNMENT_ALERT, [
      { field: 'confirmOpen', code: 'OPEN_ASSIGNMENT', message: OPEN_ASSIGNMENT_ALERT },
    ]);
}
