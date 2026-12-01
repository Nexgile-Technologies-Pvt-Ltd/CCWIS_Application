import { person } from '@ccwis/db';
import { inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** CJAMS toast text (video 1 f0030; video 3 f0044). */
export const CAREGIVER_MARITAL_WARNING =
  'Please enter the marital status (mandatory) for the caregiver in the person profile.';

/**
 * Increment 149: a caregiver whose marital status `person.caregiver-marital-status` flags (not
 * recorded, or Unknown as in the video) gets the CJAMS warning when the relationship is saved. It
 * warns; the relationship is still saved, as in the video.
 */
export async function caregiverWarnings(
  tx: Tx,
  defs: DefinitionReader,
  caregiverIds: readonly string[],
): Promise<string[]> {
  if (!caregiverIds.length) return [];
  const rows = await tx.db
    .select({ id: person.id, maritalStatus: person.maritalStatus })
    .from(person)
    .where(inArray(person.id, [...caregiverIds]));
  for (const r of rows) {
    const out = (
      await defs.decide(tx, 'person.caregiver-marital-status', { maritalStatus: r.maritalStatus ?? '' })
    ).outputs[0];
    if (out?.['warn'] === true) return [CAREGIVER_MARITAL_WARNING];
  }
  return [];
}
