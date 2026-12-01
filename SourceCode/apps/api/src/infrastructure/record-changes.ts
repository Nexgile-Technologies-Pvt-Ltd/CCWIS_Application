import { eventName } from '@ccwis/contracts';

/**
 * Increment 164: "this record changed", derived from the audit trail. Every business write audits
 * the record it changed (`tx.audit`, entity type and id); for the entity types a read model
 * watches (the search indexers register theirs at start-up), the unit of work publishes one
 * `audit.Record.Changed.v1` outbox event per changed record per transaction, in the same
 * transaction. So a read model sees every change without each write site publishing its own event.
 */
export const RECORD_CHANGED = eventName('audit', 'Record', 'Changed');

/**
 * Audit actions that record a read or a message about the record, not a change of it (a view, a
 * reveal, a download, an export; increment 162's `notify.notified`, audited on the record the
 * notification is about).
 */
const READ_ACTION = /(viewed|revealed|downloaded|exported|notified|[.-]read)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class RecordChangeFeed {
  private readonly types = new Set<string>();

  watch(types: readonly string[]): void {
    for (const t of types) this.types.add(t);
  }

  /** Whether an audit entry is a change of a watched record (with a uuid id: the outbox needs one). */
  isChange(entry: {
    readonly action: string;
    readonly entityType: string;
    readonly entityId: string;
  }): boolean {
    return this.types.has(entry.entityType) && !READ_ACTION.test(entry.action) && UUID.test(entry.entityId);
  }
}
