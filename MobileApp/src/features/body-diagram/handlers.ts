import type { HandlerRegistry } from '@/core/sync/handlers';
import { register } from '@/core/sync/handlers';
import * as repo from './repo';

/**
 * Outcomes of body-diagram.save (MOB-SYNC-03, MOB-BODY-08). Applied: the diagram is in CCWIS with its
 * version, and the version it corrects is marked superseded (kept, read-only). Refused: the diagram
 * goes to Needs attention with the server's messages and becomes editable to fix.
 */
export function registerBodyDiagramHandlers(registry: HandlerRegistry): void {
  register(registry, 'body-diagram.save', {
    async onApplied(tx, item, result, now) {
      if (!item.recordId || !result.record) return;
      const d = await repo.getDiagram(tx, item.recordId);
      if (!d) return;
      if (d.commandId !== item.commandId) {
        // An older command of the same diagram: only the version is worth keeping.
        await repo.updateDiagram(tx, d.id, { version: result.record.version }, now);
        return;
      }
      await repo.updateDiagram(tx, d.id, { state: 'synced', version: result.record.version, syncedAt: now, errors: null }, now);
      if (d.previousId) await repo.updateDiagram(tx, d.previousId, { state: 'superseded' }, now);
      await repo.pruneOrphans(tx);
    },
    async onAttention(tx, item, result, now) {
      if (!item.recordId) return;
      const d = await repo.getDiagram(tx, item.recordId);
      if (!d || d.commandId !== item.commandId) return;
      const e = result.error;
      const errors = e ? (e.details.length ? [...e.details] : [{ code: e.code, message: e.message }]) : [{ code: result.result, message: result.result }];
      await repo.updateDiagram(tx, d.id, { state: 'attention', errors }, now);
    },
  });
}
