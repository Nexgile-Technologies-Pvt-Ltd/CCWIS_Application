import type { Scalar } from '@ccwis/engine-rules';
import {
  type FieldDefinition,
  type FormDefinition,
  type FormResponse,
  type GridRow,
  missingRequired,
} from '@ccwis/engine-forms';

/**
 * Increment 240 (B14, OOH-48): the youth transition plan's automatic fields, read by the rows of
 * `casework.transition-plan-fields` (the `source` vocabulary is documented with the table), and the
 * rules on the user input of each page. Pure, so each piece has a unit test; the snapshot service
 * gathers the context and the plan service stores the answers.
 */

/** One row of `casework.transition-plan-fields`. */
export interface TransitionPlanFieldRow {
  readonly section: string;
  readonly field: string;
  readonly source: string;
  readonly sourceLabel: string;
}

/** `ok` (a value), `empty` (nothing recorded), `no-access` (the reader may not see the source). */
export type TransitionPlanFieldStatus = 'ok' | 'empty' | 'no-access';

/** An automatic field as stored in the version's snapshot and shown read-only. */
export interface TransitionPlanField {
  readonly field: string;
  readonly source: string;
  readonly sourceLabel: string;
  /** The read permission a viewer needs to see the value, or null. */
  readonly permission: string | null;
  readonly status: TransitionPlanFieldStatus;
  readonly text: string | null;
}

/** A current health record as the person module gives it. */
export interface HealthLine {
  readonly type: string;
  readonly description: string;
  readonly provider: string | null;
}

export interface TransitionPlanSourceContext {
  readonly name: string | null;
  readonly age: number | null;
  readonly birthDate: string | null;
  /** The Gender value's label on the person record. */
  readonly gender: string | null;
  readonly school: string | null;
  /** The version's own range, e.g. "0–60 days: 2026-09-01 – 2026-10-31". */
  readonly timeFrame: string | null;
  /** Current health records by type; null when the author may not read health. */
  readonly health: Readonly<Record<string, readonly HealthLine[]>> | null;
  /** The permission health needs (`person.sensitive.read`). */
  readonly healthPermission: string;
  /** The primary goal of the current permanency plan, as a `ytp-permanency-plan` label. */
  readonly permanency: { readonly primaryGoal: string | null } | null;
}

const str = (v: Scalar | undefined) => (v === null || v === undefined ? '' : String(v));

export function parseFieldRows(
  section: string,
  outputs: readonly Readonly<Record<string, Scalar>>[],
): TransitionPlanFieldRow[] {
  return outputs.map((o) => ({
    section,
    field: str(o['field']),
    source: str(o['source']),
    sourceLabel: str(o['sourceLabel']),
  }));
}

/** The health record types the rows read (`health:<type>`, provider-first/-rest → provider). */
export function healthTypes(rows: readonly TransitionPlanFieldRow[]): string[] {
  const types = rows
    .filter((r) => r.source.startsWith('health:'))
    .map((r) => r.source.slice('health:'.length).replace(/-(first|rest)$/, ''));
  return [...new Set(types)];
}

const line = (h: HealthLine) => [h.description, h.provider].filter(Boolean).join(' · ');
const lines = (list: readonly HealthLine[]) => (list.length ? list.map(line).join('\n') : null);

function valueOf(
  source: string,
  ctx: TransitionPlanSourceContext,
): { text: string | null; denied?: boolean } {
  const [kind, what = ''] = source.split(':', 2) as [string, string?];
  switch (kind) {
    case 'person':
      switch (what) {
        case 'name':
          return { text: ctx.name };
        case 'age':
          return { text: ctx.age === null ? null : String(ctx.age) };
        case 'birthDate':
          return { text: ctx.birthDate };
        case 'gender':
          return { text: ctx.gender };
        case 'school':
          return { text: ctx.school };
        default:
          return { text: null };
      }
    case 'plan':
      return { text: what === 'timeFrame' ? ctx.timeFrame : null };
    case 'health': {
      if (!ctx.health) return { text: null, denied: true };
      const type = what.replace(/-(first|rest)$/, '');
      const list = ctx.health[type] ?? [];
      if (what.endsWith('-first')) return { text: list[0] ? line(list[0]) : null };
      if (what.endsWith('-rest')) return { text: lines(list.slice(1)) };
      return { text: lines(list) };
    }
    case 'permanency':
      return { text: what === 'primaryGoal' ? (ctx.permanency?.primaryGoal ?? null) : null };
    default:
      return { text: null };
  }
}

/** One automatic field's value from the context. */
export function resolveField(
  row: TransitionPlanFieldRow,
  ctx: TransitionPlanSourceContext,
): TransitionPlanField {
  const permission = row.source.startsWith('health:') ? ctx.healthPermission : null;
  const { text, denied } = valueOf(row.source, ctx);
  return {
    field: row.field,
    source: row.source,
    sourceLabel: row.sourceLabel,
    permission,
    status: denied ? 'no-access' : text ? 'ok' : 'empty',
    text: denied ? null : text,
  };
}

/** A stored field as a viewer sees it: a value whose source the viewer may not read is withheld. */
export function forViewer(f: TransitionPlanField, permissions: ReadonlySet<string>): TransitionPlanField {
  return f.permission && !permissions.has(f.permission) ? { ...f, status: 'no-access', text: null } : f;
}

/** The section's fields the user types: every field but the automatic ones. */
export function userSection(form: FormDefinition, section: string, automatic: ReadonlySet<string>) {
  const s = form.sections.find((x) => x.key === section);
  return s ? { ...s, fields: s.fields.filter((f) => !automatic.has(f.key)) } : null;
}

/**
 * A grid with one row per code value (DOCUMENTATION's official documents, the insurance kinds):
 * the rows in the code table's order, each keeping what was entered for its label, and nothing
 * else (a row cannot be added or removed).
 */
export function fixedRows(
  column: string,
  labels: readonly string[],
  saved: readonly GridRow[] | undefined,
): GridRow[] {
  return labels.map((label) => ({ ...(saved?.find((r) => r[column] === label) ?? {}), [column]: label }));
}

/** The answers of one page as stored: only the section's user fields, with the checkbox defaults. */
export function cleanSection(fields: readonly FieldDefinition[], answers: FormResponse): FormResponse {
  const out: Record<string, FormResponse[string]> = {};
  for (const f of fields) {
    if (f.type === 'guidance') continue;
    const value = answers[f.key];
    if (f.type === 'checkbox') out[f.key] = value === true;
    else if (value !== undefined) out[f.key] = value;
  }
  return out;
}

/** The required answers a page still lacks (their messages), for the done mark and the submit guard. */
export function missingIn(
  form: FormDefinition,
  section: string,
  answers: FormResponse | undefined,
): string[] {
  const s = form.sections.find((x) => x.key === section);
  if (!s) return [];
  return missingRequired({ ...form, sections: [s] }, answers ?? {}).map((m) => m.message);
}
