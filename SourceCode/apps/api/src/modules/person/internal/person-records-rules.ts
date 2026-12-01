import { ValidationError } from '@ccwis/contracts';
import type { FormResponse } from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/**
 * Video 10 validation (spec C-2.9, C-2.12, C-2.3): what the person record tabs decide from data.
 * - `minAge` of a kind (`person-records.kinds` v4): Military is for adults; a younger person's tab
 *   says so and the API refuses the entry.
 * - The NYTD survey wave of a response, from the youth's age on the survey date and the federal
 *   ages in `reporting.nytd-parameters` (baseline 17, follow-ups 19 and 21).
 * - Subject types a record is filed under when it is replaced by an edit or entered in error: it
 *   leaves the profile's list (and the NYTD extract) but is never deleted.
 */
export const REPLACED_RECORD_SUBJECT = 'person.record.replaced';
export const REMOVED_RECORD_SUBJECT = 'person.record.removed';
const NYTD_PARAMETERS = 'reporting.nytd-parameters';

/** Whole years between a birth date and a day (both YYYY-MM-DD). */
export function ageOn(birthDate: string | null, on: string): number | null {
  if (!birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** The kind may be recorded for this person: refuses a person younger than its `minAge`. */
export function assertAge(label: string, minAge: number, birthDate: string | null, today: string): void {
  if (minAge <= 0) return;
  const age = ageOn(birthDate, today);
  if (age !== null && age >= minAge) return;
  throw new ValidationError(`${label} is recorded for people aged ${minAge} and over.`, [
    { field: 'kind', code: 'AGE_LIMIT', message: `Only for people aged ${minAge} and over.` },
  ]);
}

export interface NytdWaves {
  readonly baseline: number;
  readonly first: number;
  readonly second: number;
}

/** The federal survey ages (the reporting module's parameters); null when not configured. */
export async function nytdWaves(tx: Tx, defs: Pick<DefinitionReader, 'decide'>): Promise<NytdWaves | null> {
  const value = async (setting: string) => {
    const out = await defs.decide(tx, NYTD_PARAMETERS, { setting }).catch(() => ({ outputs: [] }));
    const v = (out.outputs as readonly Record<string, unknown>[])[0]?.['value'];
    return typeof v === 'number' ? v : null;
  };
  const [baseline, first, second] = [
    await value('baseline-age'),
    await value('followup-age-first'),
    await value('followup-age-second'),
  ];
  return baseline !== null && first !== null && second !== null ? { baseline, first, second } : null;
}

/** "Age 17 (baseline)", "Age 19 (follow-up)", "Age 21 (follow-up)" or "Other survey" for a survey. */
export function nytdWave(
  waves: NytdWaves | null,
  birthDate: string | null,
  answers: FormResponse,
): { key: string; label: string } {
  const on = answers['surveyedOn'];
  const age = typeof on === 'string' ? ageOn(birthDate, on) : null;
  if (!waves || age === null) return { key: 'other', label: 'Other survey' };
  if (age >= waves.baseline && age < waves.first)
    return { key: `age-${waves.baseline}`, label: `Age ${waves.baseline} (baseline)` };
  if (age >= waves.first && age < waves.second)
    return { key: `age-${waves.first}`, label: `Age ${waves.first} (follow-up)` };
  if (age >= waves.second) return { key: `age-${waves.second}`, label: `Age ${waves.second} (follow-up)` };
  return { key: 'other', label: 'Other survey' };
}
