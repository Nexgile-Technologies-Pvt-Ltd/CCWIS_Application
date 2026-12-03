import { addAudit } from '@/core/db/repos/audit';
import { enqueue, PRIORITY } from '@/core/db/repos/outbox';
import { toZonedIso } from '@/core/util/time';
import type { CaseKind } from '@/core/api/types';
import { newId, nowIso, type ServiceContext } from './context';

/**
 * MOB-SUM-06, TA652, MOB-SEC-08: record views and interface actions made on the device are logged
 * locally and sent to the CCWIS audit trail at the next sync as record.viewed / ui.event commands
 * (C11). Only ids and codes are logged, never names or narratives (MOB-SEC-05).
 */
export async function recordViewed(
  ctx: ServiceContext,
  entityType: string,
  entityId: string,
  caseRef: { kind: CaseKind; id: string } | null = null,
): Promise<void> {
  await logEvent(ctx, 'record.viewed', { entityType, entityId, event: 'viewed' }, caseRef);
}

export async function uiEvent(
  ctx: ServiceContext,
  event: string,
  entityType: string,
  entityId: string,
  caseRef: { kind: CaseKind; id: string } | null = null,
): Promise<void> {
  await logEvent(ctx, 'ui.event', { entityType, entityId, event }, caseRef);
}

async function logEvent(
  ctx: ServiceContext,
  type: 'record.viewed' | 'ui.event',
  // CCWIS needs all three (API contract §8: record.viewed, ui.event); an event without an entity is refused.
  e: { entityType: string; entityId: string; event: string },
  caseRef: { kind: CaseKind; id: string } | null,
): Promise<void> {
  const at = toZonedIso(ctx.clock.now(), ctx.timeZone);
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await addAudit(tx, { event: `${type}:${e.event}`, entityType: e.entityType, entityId: e.entityId, at: now });
    await enqueue(tx, {
      commandId: newId(ctx),
      type,
      caseRef,
      recordId: null,
      payload: { entityType: e.entityType, entityId: e.entityId, event: e.event, at },
      capturedAt: at,
      clockOffsetMs: ctx.clock.offsetMs(),
      priority: PRIORITY.audit,
      now,
    });
  });
  ctx.db.touch('local_audit', 'outbox');
}
