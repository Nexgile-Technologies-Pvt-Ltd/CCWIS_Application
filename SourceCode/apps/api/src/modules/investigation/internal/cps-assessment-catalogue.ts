import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { ProgramAssignments } from '../../person/person.api.js';
import {
  catalogueEntry,
  catalogueFor,
  type DefinitionReader,
  type InstanceFacts,
} from '../../workflow/workflow.api.js';

/** The program area every CPS case is served under (investigation.service opens it). */
const CPS_AREA = 'child-protection';

/**
 * Increment 201 (A-3): the program areas of a CPS case — child protection, and those its people are
 * served under today (an out-of-home program after a removal, for example).
 */
export async function cpsAreas(tx: Tx, programs: ProgramAssignments, caseId: string): Promise<string[]> {
  const open = (await programs.areasOn?.(tx, 'investigation.case', caseId)) ?? [];
  return [...new Set([CPS_AREA, ...open])];
}

/**
 * The templates the CPS case lists (increment 91; increment 154 legacy and enabled; increment 201
 * the shared catalogue: offered for the case's program areas, count and last status per template,
 * legacy ones only where instances exist, and the due date — dueDays from the case start, or the
 * reassessment date of a recurring one).
 */
export async function cpsCatalogue(
  tx: Tx,
  deps: { defs: DefinitionReader; codes: CodeTableReader; programs: ProgramAssignments },
  caseId: string,
  startedAt: Date,
  instances: readonly (Omit<InstanceFacts, 'template'> & { readonly type: string })[],
) {
  const { defs } = deps;
  const listed = await catalogueFor(
    tx,
    {
      decide: (t, k, f) => defs.decide(t, k, f),
      entry: (t, k) => catalogueEntry(t, defs, k).catch(() => null),
    },
    await deps.codes.keys(tx, 'assessment-type'),
    await cpsAreas(tx, deps.programs, caseId),
    // The case's assessments are oldest first; the catalogue counts them newest first.
    instances.map((i) => ({ ...i, template: i.type })).reverse(),
  );
  return listed.map((e) => ({
    ...e,
    // Blank DUE DAYS (0) is never due; a recurring one is due again N months after the last.
    dueOn: e.reassessOn
      ? `${e.reassessOn}T12:00:00.000Z`
      : e.dueDays && e.offered
        ? new Date(startedAt.getTime() + e.dueDays * 86_400_000).toISOString()
        : null,
  }));
}
