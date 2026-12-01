import type { Scalar } from '@ccwis/engine-rules';
import { factMatches, type OohFact } from './ooh-fact-port.js';

/**
 * Increment 239 (OOH-46): the automatic fields of a case plan, read from the case record by the rows
 * of `casework.case-plan-fields` (the `source` vocabulary is documented with the table). Pure, so
 * each source kind has a unit test; the service gathers the context.
 */

/** One row of `casework.case-plan-fields`. */
export interface CasePlanFieldRow {
  readonly section: string;
  readonly field: string;
  readonly label: string;
  readonly order: number;
  readonly source: string;
  readonly sourceLabel: string;
  readonly minAge: number | null;
  readonly note: string | null;
}

/** A record the field shows (a fact, or the plan or record it read). */
export interface CasePlanItem {
  readonly label: string;
  readonly on: string | null;
  readonly until: string | null;
  readonly detail: string | null;
  readonly recordId: string | null;
}

/**
 * `ok` (a value), `empty` (nothing recorded yet), `not-tracked` (no source reports it yet, e.g. the
 * youth transition plan before 240), `no-access` (the viewer may not read the source),
 * `not-applicable` (the child's age).
 */
export type CasePlanFieldStatus = 'ok' | 'empty' | 'not-tracked' | 'no-access' | 'not-applicable';

export interface CasePlanField {
  readonly field: string;
  readonly label: string;
  readonly source: string;
  readonly sourceLabel: string;
  /** The read permission a viewer needs to see the value (a fact source's), or null. */
  readonly permission: string | null;
  readonly status: CasePlanFieldStatus;
  readonly text: string | null;
  readonly items: readonly CasePlanItem[];
}

export interface CasePlanSourceContext {
  readonly today: string;
  readonly age: number | null;
  /** The child's facts and the whole case's (233's sources the author may read). */
  readonly facts: readonly OohFact[];
  /** Whether a registered source reports the fact; whether the author may read it; its permission. */
  readonly tracked: (fact: string) => boolean;
  readonly visible: (fact: string) => boolean;
  readonly permissionOf: (fact: string) => string | null;
  /** The child's current social history record (247). */
  readonly socialHistory: {
    readonly answers: Readonly<Record<string, unknown>>;
    readonly on: string;
    readonly id: string;
  } | null;
  /** The child's current permanency plan, its code values already turned into labels. */
  readonly permanency: (Readonly<Record<string, string | null>> & { readonly id: string }) | null;
}

const str = (v: Scalar | undefined) => (v === null || v === undefined ? null : String(v));

export function parseFieldRows(section: string, outputs: readonly Readonly<Record<string, Scalar>>[]) {
  return outputs
    .map((o): CasePlanFieldRow => ({
      section,
      field: String(o['field']),
      label: String(o['label']),
      order: Number(o['order'] ?? 0),
      source: String(o['source']),
      sourceLabel: String(o['sourceLabel'] ?? ''),
      minAge: typeof o['minAge'] === 'number' ? o['minAge'] : null,
      note: str(o['note']),
    }))
    .sort((a, b) => a.order - b.order);
}

const asItem = (f: OohFact): CasePlanItem => ({
  label: f.label,
  on: f.on,
  until: f.until ?? null,
  detail: f.detail ?? null,
  recordId: f.recordId ?? null,
});

const newestFirst = (a: OohFact, b: OohFact) =>
  (a.on ?? '') < (b.on ?? '') ? 1 : (a.on ?? '') > (b.on ?? '') ? -1 : 0;

/** Resolves one field for the context. */
export function resolveField(row: CasePlanFieldRow, ctx: CasePlanSourceContext): CasePlanField {
  const base = { field: row.field, label: row.label, source: row.source, sourceLabel: row.sourceLabel };
  const out = (
    status: CasePlanFieldStatus,
    text: string | null = null,
    items: readonly CasePlanItem[] = [],
    permission: string | null = null,
  ): CasePlanField => ({ ...base, permission, status, text, items });
  if (row.minAge !== null && (ctx.age === null || ctx.age < row.minAge)) return out('not-applicable');
  const [kind, ...rest] = row.source.split(':');
  const arg = rest.join(':');
  switch (kind) {
    case 'note':
      return out('ok', row.note);
    case 'social-history': {
      const sh = ctx.socialHistory;
      if (!sh) return out('empty');
      if (arg === '@recorded') return out('ok', sh.on, [], null);
      const value = sh.answers[arg];
      const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value);
      return text ? out('ok', text) : out('empty');
    }
    case 'permanency': {
      const value = ctx.permanency?.[arg] ?? null;
      return value ? out('ok', value) : out('empty');
    }
    case 'fact':
    case 'fact-open':
    case 'facts': {
      const keys = arg.split('|');
      if (!keys.some((k) => ctx.tracked(k))) return out('not-tracked');
      const permission = keys.map((k) => ctx.permissionOf(k)).find(Boolean) ?? null;
      if (!keys.some((k) => ctx.visible(k))) return out('no-access', null, [], permission);
      let found = ctx.facts.filter((f) => keys.some((k) => factMatches(k, f.fact)));
      if (kind === 'fact-open')
        found = found.filter((f) => (f.on ?? '') <= ctx.today && (!f.until || f.until >= ctx.today));
      found = [...found].sort(newestFirst);
      const items = (kind === 'facts' ? found : found.slice(0, 1)).map(asItem);
      return items.length ? out('ok', null, items, permission) : out('empty', null, [], permission);
    }
    default:
      return out('not-tracked');
  }
}

/**
 * What a viewer sees of a stored field: a value whose source needs a permission the viewer lacks is
 * withheld (the plan was read with its author's permissions).
 */
export function forViewer(field: CasePlanField, permissions: ReadonlySet<string>): CasePlanField {
  if (!field.permission || permissions.has(field.permission)) return field;
  return { ...field, status: 'no-access', text: null, items: [] };
}
