import type { ErrorDetail } from '@ccwis/contracts';
import { cellKey, gridRows } from './grid.js';
import type { ChecklistDocument, FieldDefinition, FormResponse, GridRow } from './types.js';

/** The checklist row columns: the document key, the received box, the host's document id and name. */
const COLUMNS = new Set(['source', 'received', 'document', 'name']);

/** Increment 203: whether a checklist document must be received (its own flag, else the field's). */
export function documentRequired(field: FieldDefinition, doc: ChecklistDocument): boolean {
  return doc.required ?? !!field.required;
}

/** The checklist's row for a document (an empty row when it has none yet). */
export function checklistRow(rows: readonly GridRow[], doc: string): GridRow {
  return rows.find((r) => r['source'] === doc) ?? { source: doc };
}

/**
 * Increment 203 (A-18): errors in a required-documents checklist answer — one row per listed
 * document at most, known columns only, and every required document ticked received. A missing
 * document's error is keyed `<field>.<document>.received`, the id of its box in the renderer.
 */
export function validateChecklist(field: FieldDefinition, response: FormResponse): ErrorDetail[] {
  const value = response[field.key];
  const rows = gridRows(value);
  const invalid = (message: string): ErrorDetail[] => [
    { field: field.key, code: 'INVALID', message: `${field.label} ${message}` },
  ];
  if (value !== undefined && value !== null && (!Array.isArray(value) || rows.length !== value.length))
    return invalid('must be a list of documents');
  const docs = field.documents ?? [];
  const sources = rows.map((r) => r['source']);
  if (sources.some((s) => typeof s !== 'string' || !docs.some((d) => d.key === s)))
    return invalid('lists a document that is not on the checklist');
  if (new Set(sources).size !== sources.length) return invalid('lists a document twice');
  for (const row of rows) {
    const extra = Object.keys(row).find((k) => !COLUMNS.has(k));
    if (extra) return invalid(`has an unknown column ${extra}`);
    if (row['received'] !== undefined && row['received'] !== null && typeof row['received'] !== 'boolean')
      return invalid('must say received or not');
  }
  const errors: ErrorDetail[] = [];
  for (const doc of docs)
    if (documentRequired(field, doc) && checklistRow(rows, doc.key)['received'] !== true)
      errors.push({
        field: cellKey(field.key, doc.key, 'received'),
        code: 'REQUIRED',
        message: `${doc.label} must be received`,
      });
  return errors;
}
