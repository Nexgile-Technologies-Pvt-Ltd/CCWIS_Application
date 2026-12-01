import {
  cellShown,
  checklistRow,
  type FieldDefinition,
  type FormDefinition,
  type FormResponse,
  gridRows,
  type GridRow,
  isVisible,
  liveDecision,
  personKey,
  type SectionDefinition,
} from '@ccwis/engine-forms';
import { answerText, isImageDataUrl, type ValueContext } from './pdf-format.js';

/**
 * Increment 223 (A-5): what the assessment PDF prints, as layout-free blocks built from ANY form
 * definition and its answers — so one renderer serves every instrument. Each section (or step) is a
 * heading with its shown questions and answers; a field hidden by its `visibleWhen` (on the form, in
 * a grid row or a per-person entry) is not printed. Grids and per-person entries are tables or
 * sub-headed groups; checklists a table; ratings their anchor; decisions the worker's choice or the
 * table's result; signatures images (or "Signed by …" when the value is not an image).
 */
export type PdfBlock =
  | { readonly kind: 'heading'; readonly text: string; readonly level: 1 | 2 | 3 }
  | { readonly kind: 'pair'; readonly label: string; readonly value: string; readonly indent?: number }
  | { readonly kind: 'text'; readonly text: string; readonly indent?: number; readonly muted?: boolean }
  | {
      readonly kind: 'table';
      readonly columns: readonly string[];
      readonly rows: readonly (readonly string[])[];
      readonly indent?: number;
    }
  | {
      readonly kind: 'signature';
      readonly label: string;
      /** A PNG or JPEG data URL, or null. */
      readonly image: string | null;
      readonly caption: string;
      readonly indent?: number;
    };

export interface BlockContext extends ValueContext {
  /** "Signed by <name> on <date>" for a signature field (worker, or supervisor for supervisor fields). */
  readonly signedBy: (fieldKey: string) => string;
}

const INDENT = 14;
const NOT_ANSWERED = '—';

function signatureBlock(field: FieldDefinition, value: unknown, ctx: BlockContext, indent = 0): PdfBlock {
  const signed = typeof value === 'string' && value !== '';
  return {
    kind: 'signature',
    label: field.label,
    image: isImageDataUrl(value) ? value : null,
    caption: signed ? ctx.signedBy(field.key) : 'Not signed',
    indent,
  };
}

function guidanceBlocks(field: FieldDefinition): PdfBlock[] {
  const out: PdfBlock[] = [];
  if (field.label) out.push({ kind: 'text', text: field.label, muted: false });
  if (field.text) out.push({ kind: 'text', text: field.text, muted: true });
  (field.items ?? []).forEach((item, i) =>
    out.push({ kind: 'text', text: `${i + 1}. ${item}`, indent: INDENT }),
  );
  if (field.table) out.push({ kind: 'table', columns: field.table.columns, rows: field.table.rows });
  return out;
}

function cellText(column: FieldDefinition, row: GridRow, ctx: BlockContext): string {
  if (!cellShown(column, row)) return '';
  const value = row[column.key];
  if (column.type === 'signature')
    return isImageDataUrl(value) ? 'Signed (below)' : value ? ctx.signedBy(column.key) : '';
  return answerText(column, value ?? undefined, ctx);
}

/** A grid as a table (a generated grid's first column names its item), then its drawn signatures. */
function gridBlocks(def: FormDefinition, field: FieldDefinition, answers: FormResponse, ctx: BlockContext) {
  const rows = gridRows(answers[field.key]);
  if (!rows.length) return [{ kind: 'pair', label: field.label, value: 'None' } as PdfBlock];
  const columns = (field.columns ?? []).filter((c) => c.type !== 'guidance');
  const labels = new Map(def.sections.flatMap((s) => s.fields).map((f) => [f.key, f.label]));
  const from = field.rowsFrom;
  const head = [...(from ? [from.label] : []), ...columns.map((c) => c.label)];
  const body = rows.map((row) => [
    ...(from ? [labels.get(String(row['source'] ?? '')) ?? String(row['source'] ?? '')] : []),
    ...columns.map((c) => cellText(c, row, ctx)),
  ]);
  const out: PdfBlock[] = [
    { kind: 'text', text: field.label },
    { kind: 'table', columns: head, rows: body },
  ];
  rows.forEach((row, i) =>
    columns
      .filter((c) => c.type === 'signature' && cellShown(c, row) && isImageDataUrl(row[c.key]))
      .forEach((c) =>
        out.push(
          signatureBlock({ ...c, label: `${field.label}, row ${i + 1}: ${c.label}` }, row[c.key], ctx),
        ),
      ),
  );
  return out;
}

function checklistBlocks(field: FieldDefinition, answers: FormResponse): PdfBlock[] {
  const rows = gridRows(answers[field.key]);
  return [
    { kind: 'text', text: field.label },
    {
      kind: 'table',
      columns: ['Document', 'Received', 'File'],
      rows: (field.documents ?? []).map((d) => {
        const row = checklistRow(rows, d.key);
        return [d.label, row['received'] === true ? 'Yes' : 'No', String(row['name'] ?? '')];
      }),
    },
  ];
}

/** The blocks of one shown field of the form (not of a per-person entry). */
export function fieldBlocks(
  def: FormDefinition,
  field: FieldDefinition,
  answers: FormResponse,
  ctx: BlockContext,
): PdfBlock[] {
  const indent = field.indent ? INDENT : 0;
  switch (field.type) {
    case 'guidance':
      return guidanceBlocks(field);
    case 'grid':
      return gridBlocks(def, field, answers, ctx);
    case 'checklist':
      return checklistBlocks(field, answers);
    case 'signature':
      return [signatureBlock(field, answers[field.key], ctx, indent)];
    case 'decision': {
      const value = liveDecision(def, field, answers);
      const words = value ? answerText(field, value, ctx) : '';
      return [{ kind: 'pair', label: field.label, value: words || NOT_ANSWERED, indent }];
    }
    default:
      return [
        {
          kind: 'pair',
          label: field.label,
          value: answerText(field, answers[field.key], ctx) || NOT_ANSWERED,
          indent,
        },
      ];
  }
}

/** A per-person section: one sub-headed group per entry ("Caregiver 1: name"), its shown fields. */
function repeatBlocks(section: SectionDefinition, answers: FormResponse, ctx: BlockContext): PdfBlock[] {
  const repeat = section.repeat!;
  const entries = gridRows(answers[section.key]);
  if (!entries.length) return [{ kind: 'text', text: 'No entries.', muted: true }];
  const pick = personKey(section);
  return entries.flatMap((entry, i) => {
    const person = entry[pick];
    const name = typeof person === 'string' && person ? ctx.label(repeat.persons, person) : '';
    const out: PdfBlock[] = [
      { kind: 'heading', level: 3, text: `${repeat.personLabel} ${i + 1}${name ? `: ${name}` : ''}` },
    ];
    for (const field of section.fields) {
      if (field.type === 'guidance' || !cellShown(field, entry)) continue;
      const indent = INDENT + (field.indent ? INDENT : 0);
      if (field.type === 'signature') {
        out.push(signatureBlock(field, entry[field.key], ctx, indent));
        continue;
      }
      const value = answerText(field, entry[field.key] ?? undefined, ctx);
      out.push({ kind: 'pair', label: field.label, value: value || NOT_ANSWERED, indent });
    }
    return out;
  });
}

/** Every section (or step) of the form with its shown questions and answers. */
export function formBlocks(def: FormDefinition, answers: FormResponse, ctx: BlockContext): PdfBlock[] {
  const out: PdfBlock[] = [];
  def.sections.forEach((section, i) => {
    const title = def.stepper ? `Step ${i + 1} of ${def.sections.length}: ${section.label}` : section.label;
    out.push({ kind: 'heading', level: 2, text: title });
    if (section.repeat) {
      out.push(...repeatBlocks(section, answers, ctx));
      return;
    }
    for (const field of section.fields)
      if (isVisible(field, answers)) out.push(...fieldBlocks(def, field, answers, ctx));
  });
  return out;
}
