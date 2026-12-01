import type { ErrorDetail } from '@ccwis/contracts';
import type {
  ChecklistDocument,
  FormDefinition,
  FormProgress,
  FormResponse,
  GridRow,
} from '@ccwis/engine-forms';
import { formFields, sectionOf } from '@ccwis/engine-forms';
import type { StepItem } from './record-parts.component';

/**
 * Increment 203: the pure parts of the form renderer's stepper mode and form rail — the step list
 * items, the error wording, checklist rows and the rail model — kept out of the components so they
 * stay small and are unit-tested without Angular.
 */

/** A draft save of one step: the host decides how to store it. */
export interface StepDraft {
  /** The section (step) the worker saved from. */
  readonly section: string;
  readonly response: FormResponse;
}

/** The worker asked to upload a file for a checklist document; the host calls `attach` when stored. */
export interface FormUploadRequest {
  readonly field: string;
  readonly document: ChecklistDocument;
  attach(documentId: string, name: string): void;
}

/** Increment 203 (D form notes): what the form rail shows, from the engine's live progress. */
export interface FormRailModel {
  /** The live score totals and scored level (a scored form), or null. */
  readonly score: {
    readonly totals: readonly { readonly label: string; readonly value: number }[];
    readonly level: string | null;
  } | null;
  /** The decision field's live value in words (null value: not decided yet), or null. */
  readonly decision: { readonly label: string; readonly value: string | null } | null;
  /** Missing required answers; `field` is what `jumpTo` takes. */
  readonly missing: readonly { readonly field: string; readonly text: string; readonly step: string }[];
  readonly stepsDone: number;
  readonly stepsTotal: number;
}

/** A follow-up linked to the form (host data, e.g. "Placement request required"). */
export interface RailFollowUp {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly done?: boolean;
  /** Increment 205: the text of a button that starts it (the rail emits `follow` with the key). */
  readonly action?: string;
}

/** One entry of the approval trail (host data). */
export interface RailApproval {
  readonly key: string;
  /** When, as the host formats it (e.g. "Nov 4, 2026 10:15"). */
  readonly at: string;
  readonly actor: string;
  readonly action: string;
  readonly comment?: string;
}

type Label = (table: string, key: string) => string;

/** The summary wording of an error: a grid cell, a per-person entry or a checklist document by name. */
export function errorText(def: FormDefinition, e: ErrorDetail): string {
  const [key, row, column] = (e.field ?? '').split('.');
  const section = def.sections.find((s) => s.repeat && s.key === key);
  const field = formFields(def).find((f) => f.key === key);
  if (field?.type === 'checklist' && row !== undefined) return `${field.label}: ${e.message}`;
  const col = field?.type === 'grid' ? field.columns?.find((c) => c.key === column) : undefined;
  if (!field || !col || row === undefined) return e.message;
  const where = section
    ? `${section.repeat?.personLabel ?? 'entry'} ${Number(row) + 1}`
    : field.rowsFrom
      ? `item ${row.replace(/^\D+/, '')}`
      : `row ${Number(row) + 1}`;
  return `${field.label}, ${where}, ${col.label}: ${e.message}`;
}

/** The step list: number, icon, label, and how many required answers are missing. */
export function stepItems(progress: FormProgress, showMissing: boolean): StepItem[] {
  return progress.steps.map((s) => ({
    key: s.key,
    label: s.label,
    icon: s.icon,
    ...(showMissing && s.missing
      ? { hint: `${s.missing} required answer${s.missing === 1 ? '' : 's'} missing` }
      : {}),
  }));
}

/** The upload request for a checklist document; `attach` ticks it received with the stored file. */
export function uploadRequest(
  field: string,
  document: ChecklistDocument,
  rows: () => readonly GridRow[],
  set: (rows: GridRow[]) => void,
): FormUploadRequest {
  return {
    field,
    document,
    attach: (id, name) => set(withDocument(rows(), document.key, { received: true, document: id, name })),
  };
}

/** The action bar's status line, e.g. "Step 2 of 5. 3 required answers missing." */
export function stepStatus(progress: FormProgress, index: number): string {
  const n = progress.missing.length;
  const where = `Step ${index + 1} of ${progress.steps.length}`;
  return n ? `${where}. ${n} required answer${n === 1 ? '' : 's'} missing.` : `${where}. Nothing missing.`;
}

/** The checklist rows with one document's row changed (added when it had none). */
export function withDocument(rows: readonly GridRow[], doc: string, change: Readonly<GridRow>): GridRow[] {
  const has = rows.some((r) => r['source'] === doc);
  const next = rows.map((r) => (r['source'] === doc ? { ...r, ...change } : { ...r }));
  return has ? next : [...next, { source: doc, ...change }];
}

/** The rail model: score columns by label, the decision in words, the missing items by step. */
export function railModel(def: FormDefinition, progress: FormProgress, label: Label): FormRailModel {
  const scoring = def.scoring;
  const decisionTable = progress.decision
    ? formFields(def).find((f) => f.key === progress.decision?.field)?.codeTable
    : undefined;
  const value = progress.decision?.value ?? null;
  return {
    score:
      progress.scores && scoring
        ? {
            totals: scoring.columns.map((c) => ({
              label: c.label,
              value: progress.scores?.totals[c.key] ?? 0,
            })),
            level: progress.scores.level,
          }
        : null,
    decision: progress.decision
      ? {
          label: progress.decision.label,
          value: value && decisionTable ? label(decisionTable, value) : value,
        }
      : null,
    missing: progress.missing.map((m) => ({
      field: m.field,
      text: errorText(def, { field: m.field, code: 'REQUIRED', message: m.message }),
      step: sectionOf(def, m.field)?.label ?? '',
    })),
    stepsDone: progress.steps.filter((s) => s.done).length,
    stepsTotal: progress.steps.length,
  };
}
