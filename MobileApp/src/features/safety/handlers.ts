import { register, type HandlerRegistry } from '@/core/sync/handlers';
import * as repo from './repo';
import type { TrackPayload } from './location';

/**
 * Device side of the safety commands' outcomes (API contract §8.3). safety.check-in and
 * safety.check-out need nothing beyond the outbox's own record: the safety screen reads their send
 * state from it, and a refusal shows in Needs attention like any other item (MOB-SYNC-03).
 * location.track: once CCWIS holds the points, the device deletes its copies (minimum necessary,
 * tech §3.1; MOB-SEC-11).
 */
export function registerSafetyHandlers(registry: HandlerRegistry): void {
  register(registry, 'location.track', {
    async onApplied(tx, item) {
      const p = item.payload as TrackPayload;
      if (p.reason !== 'tracking' || !p.activityId) return;
      await repo.deleteQueuedPoints(
        tx,
        p.activityId,
        p.points.map((x) => x.time),
      );
    },
  });
}
