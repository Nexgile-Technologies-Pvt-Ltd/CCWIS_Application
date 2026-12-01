import type { FormDefinition } from '@ccwis/engine-forms';
import type { Tx } from '../infrastructure/unit-of-work.js';
import { anchorLevel, type OrgUnitReader } from '../modules/platform/platform.api.js';

/**
 * Increment 206 (exit survey "Select your Jurisdiction"): the host option list of the agency's
 * jurisdictions — its organisation units at the anchor level (the county by default; a circuit or
 * district where the agency names its levels so). The web lists them from the assessment pre-fill
 * context; the server checks an answer against the same list.
 */
export const JURISDICTIONS = 'org.counties';

export interface Jurisdiction {
  readonly id: string;
  readonly name: string;
}

export async function jurisdictions(tx: Tx, units: OrgUnitReader): Promise<Jurisdiction[]> {
  const anchor = anchorLevel(await units.levels(tx));
  return (await units.all(tx))
    .filter((u) => u.level === anchor)
    .map((u) => ({ id: u.id, name: u.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether a form picks a jurisdiction (so the list is read only when needed). */
export const usesJurisdictions = (def: FormDefinition): boolean =>
  def.sections.some((s) => s.fields.some((f) => f.optionsFrom === JURISDICTIONS));

/** The option ids of the jurisdiction list for a form that uses it (none otherwise). */
export async function jurisdictionOptions(
  tx: Tx,
  units: OrgUnitReader | undefined,
  def: FormDefinition,
): Promise<Record<string, string[]>> {
  if (!units || !usesJurisdictions(def)) return {};
  return { [JURISDICTIONS]: (await jurisdictions(tx, units)).map((j) => j.id) };
}
