import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { RowChangeView, RowHistory } from '../../audit/audit.api.js';
import type { UserDirectory } from '../../authz/authz.api.js';
import type { CodeTableReader } from '../../config/config.api.js';

/** How one column reads in a history: its label and, for coded values, the code table. */
export interface HistoryField {
  readonly label: string;
  readonly codeTable?: string;
}

/** One changed value: when, by whom, what it is now and what it was (CJAMS history grids). */
export interface ChangeEntry {
  readonly updatedOn: string;
  readonly updatedBy: string;
  readonly field: string;
  readonly current: string;
  readonly previous: string;
}

export interface ChangeHistoryDeps {
  readonly history: RowHistory;
  readonly users: Pick<UserDirectory, 'names'>;
  readonly codes: Pick<CodeTableReader, 'labelOf'>;
}

/**
 * Increment 153 (CJAMS allegation HISTORY, v1 @64m00s; findings audit grid UPDATED ON / UPDATED BY /
 * CURRENT INFO / PREVIOUS INFO, v1 @67m56s): the captured row changes (audit.row_change) of the
 * named columns, newest first, as text. With `replacedOnly` a first entry of a value is not a change:
 * only values that replaced an earlier one are listed (the findings grid shows "No Items!" after the
 * first save); otherwise the record's first save is listed too.
 */
export async function changeEntries(
  tx: Tx,
  deps: ChangeHistoryDeps,
  table: string,
  rowIds: readonly string[],
  fields: Readonly<Record<string, HistoryField>>,
  options: {
    replacedOnly?: boolean;
    extra?: (change: RowChangeView) => Promise<Omit<ChangeEntry, 'updatedBy'>[]>;
  } = {},
): Promise<ChangeEntry[]> {
  const changes = (await deps.history.changes(tx, table, rowIds)).filter(
    (c) => c.action === 'update' || (!options.replacedOnly && c.action === 'insert'),
  );
  const names = await deps.users.names(
    tx,
    changes.map((c) => c.actorId ?? ''),
  );
  const out: ChangeEntry[] = [];
  for (const c of changes) {
    const updatedBy = (c.actorId && names[c.actorId]) || 'System';
    for (const [column, field] of Object.entries(fields)) {
      if (!c.after || !(column in c.after)) continue;
      const previous = await asText(tx, deps, field, c.before?.[column]);
      if (!previous && options.replacedOnly) continue;
      const current = await asText(tx, deps, field, c.after[column]);
      if (current === previous || (!current && !previous)) continue;
      out.push({ updatedOn: c.occurredAt, updatedBy, field: field.label, current, previous });
    }
    for (const e of (await options.extra?.(c)) ?? []) out.push({ ...e, updatedBy });
  }
  return out.sort((a, b) => b.updatedOn.localeCompare(a.updatedOn));
}

/** A stored value as text: code labels for coded values, Yes/No, lists joined. */
export async function asText(
  tx: Tx,
  deps: Pick<ChangeHistoryDeps, 'codes'>,
  field: HistoryField,
  value: unknown,
): Promise<string> {
  if (value == null || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const items = Array.isArray(value) ? value.map(String) : [String(value)];
  if (!field.codeTable) return items.join(', ');
  const labels = await Promise.all(
    items.map(async (k) => (await deps.codes.labelOf(tx, field.codeTable!, k)) ?? k),
  );
  return labels.join(', ');
}
