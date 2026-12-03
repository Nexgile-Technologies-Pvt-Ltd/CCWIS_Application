import * as contacts from '../db/repos/contacts';
import type { HandlerRegistry } from './handlers';
import { register } from './handlers';

/**
 * Outcomes of contact-note commands (MOB-SYNC-03, MOB-VIS-07): applied shows the CCWIS contact ID;
 * a refusal keeps the note on the device in Needs attention with the server's field messages.
 */
export function registerContactHandlers(registry: HandlerRegistry): void {
  register(registry, ['contact.record', 'contact.update', 'contact.revise'], {
    async onApplied(tx, item, result, now) {
      if (!item.recordId || !result.record) return;
      const c = await contacts.getContact(tx, item.recordId);
      if (!c) return;
      // A later correction may be waiting; only the latest command settles the note.
      const later = await tx.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM outbox WHERE record_id = ? AND seq > ? AND state IN ('queued', 'sending', 'attention')`,
        [item.recordId, item.seq],
      );
      if ((later?.n ?? 0) > 0) {
        await tx.run('UPDATE contact SET version = ?, contact_number = COALESCE(?, contact_number) WHERE id = ?', [
          result.record.version,
          result.record.contactNumber ?? null,
          item.recordId,
        ]);
        return;
      }
      await contacts.markContactApplied(tx, item.recordId, result.record, now);
    },
    async onAttention(tx, item, result, now) {
      if (!item.recordId) return;
      await contacts.setContactState(tx, item.recordId, 'attention', now, {
        errors: [
          ...(result.error?.details ?? []),
          ...(result.error && !result.error.details.length ? [{ code: result.error.code, message: result.error.message }] : []),
        ],
      });
    },
  });
}
