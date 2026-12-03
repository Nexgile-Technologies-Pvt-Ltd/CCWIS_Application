import { TransportError, type MobileApi } from '@/core/api/client';
import type { MobileSettings } from '@/core/api/types';
import * as attachments from '@/core/db/repos/attachments';
import { fullJitterMs } from '@/core/sync/backoff';
import type { FileStep } from '@/core/sync/engine';
import { boundMedia, randomUnit, type MediaContext } from './context';
import { queueComplete, releaseAnnotations, releaseCaptured } from './commands';
import { isHeavyMedia } from './rules';
import * as repo from './repo';

/**
 * The file step the sync engine runs between pushes (Spec, tech §6.6; MOB-ATT-04, MOB-ATT-06,
 * MOB-ATT-08):
 * 1. queue file.attach for captured files whose owner CCWIS now holds (a sweep; usually done already
 *    by the note's applied handler);
 * 2. upload every file whose document exists: PUT the decrypted bytes to the upload URL with the
 *    declared type and exact size, getting a fresh URL first when it has expired;
 * 3. on success queue file.complete, which the engine sends straight after.
 * A failed upload retries automatically with backoff and a fresh URL. Resuming a large file from its
 * last confirmed part needs multipart uploads in CCWIS (server change C7), which do not exist yet;
 * until then a retry sends the whole file again.
 * In low-bandwidth mode photos, video and audio wait unless the worker chose to send them.
 */
export const URL_MARGIN_MS = 15_000;

export type UploadOutcome = 'uploaded' | 'held' | 'later' | 'retry' | 'attention' | 'offline';

export const mediaFileStep: FileStep = {
  async run({ api, lowBandwidth, settings }) {
    const ctx = boundMedia();
    if (!ctx) return false;
    return runFileStep(ctx, api, { lowBandwidth, settings });
  },
};

export async function runFileStep(ctx: MediaContext, api: MobileApi, opts: { lowBandwidth: boolean; settings: MobileSettings }): Promise<boolean> {
  const nowIso = () => new Date(ctx.clock.now()).toISOString();
  const released = await ctx.db.transaction(async (tx) => (await releaseCaptured(tx, ctx, nowIso())) + (await releaseAnnotations(tx, ctx, nowIso())));
  let changed = released > 0;
  // Files released here are attached by the push that follows this step; their upload needs one more
  // pass, which the engine runs straight after this cycle.
  if (released > 0) ctx.requestSync?.('submit');
  for (const a of await attachments.listAttachmentsInState(ctx.db, ['upload'])) {
    const outcome = await uploadOne(ctx, api, a, opts);
    if (outcome === 'uploaded' || outcome === 'attention') changed = true;
    if (outcome === 'offline') break;
  }
  if (changed) ctx.db.touch('attachment', 'media_file', 'outbox', 'annotation');
  return changed;
}

export async function uploadOne(
  ctx: MediaContext,
  api: MobileApi,
  a: attachments.Attachment,
  opts: { lowBandwidth: boolean; settings: MobileSettings },
): Promise<UploadOutcome> {
  const mf = await repo.ensureMediaFile(ctx.db, a.id);
  if (opts.lowBandwidth && isHeavyMedia(a.kind) && !mf.sendNow) return 'held';
  if (mf.nextUploadAt && Date.parse(mf.nextUploadAt) > ctx.clock.now()) return 'later';

  let bytes: Uint8Array;
  try {
    bytes = await ctx.vault.read(a);
  } catch {
    return attention(ctx, a.id, { code: 'FILE_UNREADABLE', message: 'This file could not be read on this device.' });
  }

  let url = a.uploadUrl;
  // Two tries in one pass: an expired or refused URL gets a fresh one straight away (tech §6.6 step 4).
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!url || !a.uploadExpiresAt || Date.parse(a.uploadExpiresAt) - URL_MARGIN_MS <= ctx.clock.now() || attempt > 0) {
      const fresh = await freshUrl(ctx, api, a, opts.settings);
      if (fresh.kind !== 'url') return fresh.kind;
      url = fresh.url;
      a = { ...a, uploadUrl: fresh.url, uploadExpiresAt: fresh.expiresAt };
    }
    const timeoutMs = uploadTimeoutMs(a.sizeBytes, opts.settings);
    const r = await api.upload(url!, bytes, a.contentType, timeoutMs);
    if (r.ok) {
      await ctx.db.transaction(async (tx) => {
        const now = new Date(ctx.clock.now()).toISOString();
        const current = await attachments.getAttachment(tx, a.id);
        if (current?.state === 'upload') await queueComplete(tx, ctx, current, now);
      });
      return 'uploaded';
    }
    if (r.status === null) {
      await backoff(ctx, a.id, mf.uploadAttempts, opts.settings, { code: 'UPLOAD_INTERRUPTED', message: 'Saved on this device. It will send when CCWIS is reachable.' }, false);
      return 'offline';
    }
    // 403: the URL expired or is no longer valid. Anything else: try again later with a fresh URL.
    if (r.status !== 403) break;
  }
  await backoff(ctx, a.id, mf.uploadAttempts, opts.settings, { code: 'UPLOAD_FAILED', message: 'CCWIS could not take this file yet. It will try again.' }, true);
  return 'retry';
}

/** At least the request timeout, plus the time the file takes at the low-bandwidth threshold. */
export function uploadTimeoutMs(sizeBytes: number, s: Pick<MobileSettings, 'requestTimeoutSeconds' | 'lowBandwidthKbps'>): number {
  return s.requestTimeoutSeconds * 1000 + Math.ceil((sizeBytes * 8) / Math.max(1, s.lowBandwidthKbps));
}

type Fresh = { kind: 'url'; url: string; expiresAt: string } | { kind: 'offline' | 'retry' | 'attention' | 'uploaded' };

async function freshUrl(ctx: MediaContext, api: MobileApi, a: attachments.Attachment, settings: MobileSettings): Promise<Fresh> {
  const now = () => new Date(ctx.clock.now()).toISOString();
  try {
    const r = await api.freshUploadUrl(a.documentId ?? a.id);
    const expiresAt = new Date(ctx.clock.now() + r.expiresInSeconds * 1000).toISOString();
    await attachments.updateAttachment(ctx.db, a.id, { uploadUrl: r.uploadUrl, uploadExpiresAt: expiresAt }, now());
    return { kind: 'url', url: r.uploadUrl, expiresAt };
  } catch (e) {
    if (e instanceof TransportError) {
      if (e.unreachable || e.status === 401) return { kind: 'offline' };
      if (e.status === 422) {
        // CCWIS answers 422 when the upload already completed (a lost response): file.complete
        // confirms it, and "already complete" with the same hash counts as success.
        await ctx.db.transaction(async (tx) => {
          const current = await attachments.getAttachment(tx, a.id);
          if (current?.state === 'upload') await queueComplete(tx, ctx, current, now());
        });
        return { kind: 'uploaded' };
      }
      if (e.status === 403 || e.status === 404) {
        await attention(ctx, a.id, e.body ?? { code: e.code ?? 'FORBIDDEN', message: e.message });
        return { kind: 'attention' };
      }
    }
    const mf = await repo.ensureMediaFile(ctx.db, a.id);
    await backoff(ctx, a.id, mf.uploadAttempts, settings, { code: 'UPLOAD_URL_FAILED', message: 'CCWIS could not take this file yet. It will try again.' }, true);
    return { kind: 'retry' };
  }
}

async function backoff(
  ctx: MediaContext,
  id: string,
  attempts: number,
  s: Pick<MobileSettings, 'backoffMinSeconds' | 'backoffMaxSeconds'>,
  error: repo.MediaError,
  clearUrl: boolean,
): Promise<void> {
  const next = attempts + 1;
  const wait = fullJitterMs(next, s.backoffMinSeconds, s.backoffMaxSeconds, randomUnit(ctx));
  const now = new Date(ctx.clock.now()).toISOString();
  await ctx.db.transaction(async (tx) => {
    await repo.updateMediaFile(tx, id, { uploadAttempts: next, nextUploadAt: new Date(ctx.clock.now() + wait).toISOString(), lastError: error });
    if (clearUrl) await attachments.updateAttachment(tx, id, { uploadUrl: null, uploadExpiresAt: null }, now);
  });
}

async function attention(ctx: MediaContext, id: string, error: repo.MediaError): Promise<'attention'> {
  const now = new Date(ctx.clock.now()).toISOString();
  await ctx.db.transaction(async (tx) => {
    await attachments.updateAttachment(tx, id, { state: 'attention' }, now);
    await repo.updateMediaFile(tx, id, { lastError: error });
  });
  return 'attention';
}
