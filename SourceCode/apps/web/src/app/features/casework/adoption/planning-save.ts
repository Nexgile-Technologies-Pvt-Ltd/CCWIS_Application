import type { FormResponse } from '@ccwis/engine-forms';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import type { CcwisApi } from '../../../core/api/ccwis-api';

/** What a sub-step tells the stop after a save: the message, and whether to go to the next sub-step. */
export interface SubStepSaved {
  readonly message: string;
  readonly next: boolean;
}

/**
 * Increment 287 (found by the adoption live walk): every planning save (a sub-step, an effort row,
 * the disclosure) changes the adoption's version, and the stop reloads its view only afterwards. A
 * second save in between (Add effort, then "Save and continue" at once) sent the old version and was
 * refused as "Someone else changed this record". The version each save returns is kept here and
 * the next save sends the newer of it and the view's.
 */
const savedVersions = new Map<string, number>();

/** The version to send for this adoption: the view's, or the one a save since returned. */
export function versionFor(view: Pick<AdoptionStepperView, 'id' | 'version'>): number {
  return Math.max(view.version, savedVersions.get(view.id) ?? view.version);
}

/** Keeps the version a save returned (`{ version }`), for the next save of the same adoption. */
export function rememberVersion(id: string, saved: unknown): void {
  const version = (saved as { version?: unknown } | null)?.version;
  if (typeof version === 'number') savedVersions.set(id, version);
}

/** Increment 281: saves one sub-step (a section of `casework.adoption-planning`) as a draft. */
export async function saveSection(
  api: CcwisApi,
  view: AdoptionStepperView,
  section: 'efforts' | 'ties' | 'narrative',
  answers: FormResponse,
): Promise<unknown> {
  const saved = await api.caseworkPut(
    `adoptions/${view.id}/planning`,
    { section, answers },
    versionFor(view),
  );
  rememberVersion(view.id, saved);
  return saved;
}

/** A grid answer as rows (an answer saved before increment 281 may be missing). */
export function rowsOf<T>(value: unknown): T[] {
  return Array.isArray(value) ? ([...value] as T[]) : [];
}

/**
 * Increment 287 (found by the adoption live walk): each sub-step fills its model from the stop's
 * view whenever the view reloads. A reload that lands after the worker has started on the next
 * sub-step (the one the previous save triggered) wiped the ticks and the notes just entered, and the
 * sub-step was then saved empty. While a sub-step's form holds unsaved edits, the reload leaves it.
 */
export function keepEdits(forms: readonly { readonly dirty: boolean | null }[]): boolean {
  return forms.some((f) => f.dirty === true);
}
