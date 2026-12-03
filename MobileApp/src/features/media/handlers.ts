import type { Sql } from '@/core/db/driver';
import type { CommandResult } from '@/core/api/types';
import * as attachments from '@/core/db/repos/attachments';
import type { OutboxItem } from '@/core/db/repos/outbox';
import { register, type HandlerRegistry } from '@/core/sync/handlers';
import { boundMedia } from './context';
import { OWNER, queueAnnotation, releaseCaptured, type CommandContext } from './commands';
import * as repo from './repo';

/**
 * What the device does with CCWIS's answers to file commands (Spec, tech §6.6; API contract §8.3, §9).
 * Each runs inside the transaction that records the outcome in the outbox.
 */
export function registerMediaHandlers(registry: HandlerRegistry): void {
  // file.attach applied: CCWIS made the document and returned a 300-second upload URL.
  register(registry, 'file.attach', {
    async onApplied(tx, item, result, now) {
      const a = await attachments.getAttachment(tx, item.recordId ?? '');
      if (!a || !(await isLatest(tx, item))) return;
      const rec = (result.record ?? {}) as { id?: string; documentId?: string; uploadUrl?: string; expiresInSeconds?: number };
      const expires = typeof rec.expiresInSeconds === 'number' ? new Date(Date.parse(now) + rec.expiresInSeconds * 1000).toISOString() : null;
      await attachments.updateAttachment(
        tx,
        a.id,
        { state: 'upload', documentId: rec.documentId ?? rec.id ?? a.id, uploadUrl: rec.uploadUrl ?? null, uploadExpiresAt: rec.uploadUrl ? expires : null },
        now,
      );
      // "Send now" on a held file (the sync center's "Send held files now" marks the outbox item) also
      // releases its upload, which low-bandwidth mode would otherwise hold again (MOB-ATT-08).
      await repo.updateMediaFile(tx, a.id, { uploadAttempts: 0, nextUploadAt: null, lastError: null, ...(item.sendNow ? { sendNow: true } : {}) });
    },
    async onAttention(tx, item, result, now) {
      await refuse(tx, item.recordId, result, now);
    },
  });

  // file.complete applied: CCWIS hashed and scanned the file. Its hash must match the one taken at
  // capture (MOB-ATT-04); "already complete" with the same hash counts as success (API contract §8.2).
  register(registry, 'file.complete', {
    async onApplied(tx, item, result, now) {
      const a = await attachments.getAttachment(tx, item.recordId ?? '');
      if (!a || !(await isLatest(tx, item))) return;
      const serverSha = typeof result.record?.['sha256'] === 'string' ? (result.record['sha256'] as string).toLowerCase() : null;
      if (serverSha && serverSha !== a.sha256.toLowerCase()) {
        // A hash mismatch goes to Needs attention, and the file stays on the device (tech §6.6 step 6).
        await attachments.updateAttachment(tx, a.id, { state: 'attention' }, now);
        await repo.updateMediaFile(tx, a.id, {
          serverSha256: serverSha,
          lastError: { code: 'HASH_MISMATCH', message: 'The uploaded file differs from the one declared. Upload it again.' },
        });
        return;
      }
      await attachments.updateAttachment(tx, a.id, { state: 'complete' }, now);
      await repo.updateMediaFile(tx, a.id, { serverSha256: serverSha ?? a.sha256, lastError: null, sendNow: false });
      const ctx = commandContext();
      if (ctx) await queueAnnotation(tx, ctx, a.id, now).catch(() => undefined);
    },
    async onAttention(tx, item, result, now) {
      await refuse(tx, item.recordId, result, now);
    },
  });

  // file.annotate (MOB-ATT-07, C20): the annotation's CCWIS version.
  register(registry, 'file.annotate', {
    async onApplied(tx, item, result, now) {
      const note = await repo.getAnnotation(tx, item.recordId ?? '');
      if (!note) return;
      if (typeof result.record?.version === 'number') await repo.setAnnotationVersion(tx, note.id, result.record.version);
      if (await isLatest(tx, item)) await repo.updateMediaFile(tx, note.attachmentId, { annotationState: 'synced', annotationError: null });
      void now;
    },
    async onAttention(tx, item, result) {
      const note = await repo.getAnnotation(tx, item.recordId ?? '');
      if (!note) return;
      await repo.updateMediaFile(tx, note.attachmentId, { annotationState: 'attention', annotationError: errorOf(result) });
    },
  });

  // A note CCWIS applied can now take its files (Spec, tech §6.6 step 2: "once the owning note is
  // applied, file.attach returns a 300-second upload URL"). Queued in the same transaction, so the
  // same sync sends them.
  register(registry, ['contact.record', 'contact.update'], {
    async onApplied(tx, item, _result, now) {
      const ctx = commandContext();
      if (!ctx || !item.recordId) return;
      await releaseCaptured(tx, ctx, now, { type: OWNER.contact, id: item.recordId });
    },
  });
}

function commandContext(): CommandContext | null {
  return boundMedia();
}

/** Only the newest file command of its type settles the file (an older duplicate answer does not). */
async function isLatest(tx: Sql, item: OutboxItem): Promise<boolean> {
  const later = await tx.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM outbox WHERE record_id = ? AND type = ? AND seq > ? AND state IN ('queued', 'sending', 'attention')`,
    [item.recordId, item.type, item.seq],
  );
  return (later?.n ?? 0) === 0;
}

function errorOf(result: CommandResult): repo.MediaError {
  const e = result.error;
  return {
    code: e?.code ?? result.result,
    message: e?.message ?? result.result,
    details: e?.details ?? [],
    ...(e?.correlationId ? { correlationId: e.correlationId } : {}),
    reason: result.reason ?? null,
  };
}

/** Refused (422), forbidden, not found, or access lost: Needs attention; the file stays on the device. */
async function refuse(tx: Sql, attachmentId: string | null, result: CommandResult, now: string): Promise<void> {
  const a = await attachments.getAttachment(tx, attachmentId ?? '');
  if (!a) return;
  await attachments.updateAttachment(tx, a.id, { state: 'attention' }, now);
  await repo.updateMediaFile(tx, a.id, { lastError: errorOf(result) });
}
