import type { KitTone } from '@ccwis/design/angular';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';
import type { SubsidySuspension, SubsidySuspensionBody } from '../../core/api/subsidy-suspension-api';

/**
 * Increment 278: what the suspension screens say, pure. The server checks every rule (dates-valid,
 * not-ended); the form only enables SUBMIT FOR APPROVAL once something changed (GAP4-8).
 */

const STATUS: Readonly<Record<string, readonly [string, KitTone]>> = {
  incomplete: ['Incomplete', 'neutral'],
  review: ['Review', 'info'],
  approved: ['Approved', 'success'],
  denied: ['Denied', 'warning'],
};

/** The grid's status words (GAP4-9, GAP4-12); the word is always shown, never colour alone. */
export function suspensionStatus(s: Pick<SubsidySuspension, 'status' | 'change'>): {
  text: string;
  tone: KitTone;
} {
  const [text, tone] = STATUS[s.status] ?? [s.status, 'neutral'];
  return { text: s.change ? 'Review (change)' : text, tone };
}

/** The form's values ('' for a date or note not given). */
export interface SuspensionForm {
  reason: string;
  fromOn: string;
  toOn: string;
  notes: string;
}

export const blankSuspension = (): SuspensionForm => ({ reason: '', fromOn: '', toOn: '', notes: '' });

export const suspensionForm = (s: SubsidySuspension): SuspensionForm => ({
  reason: s.reason,
  fromOn: s.fromOn,
  toOn: s.toOn ?? '',
  notes: s.notes ?? '',
});

/** SUBMIT FOR APPROVAL is enabled after a change, with the reason and the start given (GAP4-8). */
export function canSubmitSuspension(form: SuspensionForm, start: SuspensionForm): boolean {
  if (!form.reason || !/^\d{4}-\d{2}-\d{2}$/.test(form.fromOn)) return false;
  return (
    form.reason !== start.reason ||
    form.fromOn !== start.fromOn ||
    form.toOn !== start.toOn ||
    form.notes.trim() !== start.notes.trim()
  );
}

export const suspensionBody = (f: SuspensionForm): SubsidySuspensionBody => ({
  reason: f.reason,
  fromOn: f.fromOn,
  toOn: f.toOn || null,
  notes: f.notes.trim() || null,
});

/** The headings that differ by program (the guardianship step and the adoption case tab). */
export const SUSPENSION_WORDS: Readonly<Record<SubsidyProgram, { readonly title: string }>> = {
  guardianship: { title: 'Suspension' },
  adoption: { title: 'Suspension of payments' },
};
