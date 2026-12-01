import type { KitTone } from '@ccwis/design/angular';
import type { SubsidyChange } from '../../core/api/subsidy-change-api';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';

/**
 * Increment 279: what the agreement changes screen says, pure. The server checks every rule
 * (change-valid); the forms only enable SUBMIT FOR APPROVAL once the required values are given.
 */

const STATUS: Readonly<Record<string, readonly [string, KitTone]>> = {
  incomplete: ['Incomplete', 'neutral'],
  review: ['Review', 'info'],
  approved: ['Approved', 'success'],
  denied: ['Denied', 'warning'],
};

/** The grid's status words; the word is always shown, never colour alone. */
export function changeStatus(status: string): { text: string; tone: KitTone } {
  const [text, tone] = STATUS[status] ?? [status, 'neutral'];
  return { text, tone };
}

/** The words that differ by program (the guardianship step and the adoption case). */
export const CHANGE_WORDS: Readonly<
  Record<SubsidyProgram, { readonly person: string; readonly persons: string; readonly switchTitle: string }>
> = {
  guardianship: { person: 'guardian', persons: 'guardians', switchTitle: 'Switch guardian' },
  adoption: {
    person: 'adoptive parent',
    persons: 'adoptive parents',
    switchTitle: 'Switch adoptive parent',
  },
};

/** The grid's "Change" column. */
export function changeKind(c: Pick<SubsidyChange, 'kind'>, program: SubsidyProgram): string {
  return c.kind === 'extension' ? 'Extension past 18' : CHANGE_WORDS[program].switchTitle;
}

export interface SwitchForm {
  effectiveOn: string;
  reason: string;
  notes: string;
}
export interface ExtensionForm {
  extendTo: string;
  reason: string;
  notes: string;
}

export const blankSwitch = (): SwitchForm => ({ effectiveOn: '', reason: '', notes: '' });
export const blankExtension = (): ExtensionForm => ({ extendTo: '', reason: '', notes: '' });

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** SUBMIT FOR APPROVAL: the effective date and the reason. */
export const canSubmitSwitch = (f: SwitchForm): boolean => ISO.test(f.effectiveOn) && !!f.reason;

/** SUBMIT FOR APPROVAL: a new end after the current end and not after the latest (the 21st birthday − 1). */
export function canSubmitExtension(
  f: ExtensionForm,
  currentEndOn: string | null,
  latest: string | null,
): boolean {
  if (!ISO.test(f.extendTo)) return false;
  if (currentEndOn && f.extendTo <= currentEndOn) return false;
  return !latest || f.extendTo <= latest;
}
