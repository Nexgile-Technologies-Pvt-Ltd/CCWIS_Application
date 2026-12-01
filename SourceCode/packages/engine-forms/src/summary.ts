import type { FieldDefinition, FieldValue, FormDefinition, FormResponse, GridRow } from './types.js';
import { isVisible } from './form.js';
import { sectionFields } from './repeat.js';
import { optionTable } from './values.js';

/** One line of a summary: the section, the field, and the answer in words. */
export interface SummaryLine {
  readonly section: string;
  readonly label: string;
  readonly value: string;
}

/** The label of an option key (from the host's option lists), or the key itself. */
export type OptionLabel = (table: string, key: string) => string;

const NOT_SHOWN = new Set(['guidance', 'signature']);

function words(field: FieldDefinition, value: FieldValue | undefined, label: OptionLabel): string {
  if (value === undefined || value === null || value === '') return '';
  const table = optionTable(field);
  if (field.type === 'rating')
    return field.scale?.anchors.find((a) => a.value === value)?.label ?? String(value);
  if (Array.isArray(value)) {
    if (field.type === 'checklist') return checklistWords(field, value as readonly GridRow[]);
    if (field.type === 'grid') return gridWords(field, value as readonly GridRow[], label);
    return (value as readonly string[]).map((k) => (table ? label(table, k) : k)).join(', ');
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return table && typeof value === 'string' ? label(table, value) : String(value);
}

/** A grid: one "a · b · c" entry per row with any answer, separated by "; ". */
function gridWords(field: FieldDefinition, rows: readonly GridRow[], label: OptionLabel): string {
  const columns = (field.columns ?? []).filter((c) => !NOT_SHOWN.has(c.type));
  return rows
    .map((row) =>
      columns
        .map((c) => words(c, row[c.key] ?? undefined, label))
        .filter(Boolean)
        .join(' · '),
    )
    .filter(Boolean)
    .join('; ');
}

/** Increment 203: a checklist reads as the documents received, e.g. "Received: Report cards". */
function checklistWords(field: FieldDefinition, rows: readonly GridRow[]): string {
  const got = (field.documents ?? []).filter((d) =>
    rows.some((r) => r['source'] === d.key && r['received'] === true),
  );
  return got.length ? `Received: ${got.map((d) => d.label).join(', ')}` : '';
}

/**
 * Increment 183 (CJAMS Plan of Safe Care Section V): the answered, shown fields of the named
 * sections in words, in form order; option keys read as their labels, grids one entry per row.
 */
export function summarise(
  def: FormDefinition,
  response: FormResponse,
  sectionKeys: readonly string[],
  label: OptionLabel,
): SummaryLine[] {
  const out: SummaryLine[] = [];
  for (const section of def.sections.filter((s) => sectionKeys.includes(s.key)))
    for (const field of sectionFields(section)) {
      if (NOT_SHOWN.has(field.type) || !isVisible(field, response)) continue;
      const value = words(field, response[field.key], label);
      if (value) out.push({ section: section.label, label: field.label, value });
    }
  return out;
}
