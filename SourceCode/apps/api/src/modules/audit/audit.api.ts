import type { Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `audit` module (increment 136, F3): record views. Modules call `viewed`
 * when a user opens one case, report or person record; whether it is logged is the agency setting
 * `audit.settings` record-views ('single' by default, 'off'). Lists and searches are not logged.
 */
export interface RecordViews {
  viewed(tx: Tx, entityType: string, entityId: string): Promise<void>;
}
export const RECORD_VIEWS = Symbol('RECORD_VIEWS');

/** One captured change of a row (audit.row_change, increment 136): who, when, and the columns. */
export interface RowChangeView {
  readonly rowId: string;
  /** insert | update | delete */
  readonly action: string;
  readonly actorId: string | null;
  readonly occurredAt: string;
  readonly before: Record<string, unknown> | null;
  readonly after: Record<string, unknown> | null;
}

/**
 * Increment 150 (CJAMS contact note History): the captured changes of a module's own rows, oldest
 * first. The calling module checks that the user may read the record before asking.
 */
export interface RowHistory {
  changes(tx: Tx, tableName: string, rowIds: readonly string[]): Promise<RowChangeView[]>;
}
export const ROW_HISTORY = Symbol('ROW_HISTORY');
