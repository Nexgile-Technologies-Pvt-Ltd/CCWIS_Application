import type { ServiceContext } from '@/services/context';
import { renderPdf, type PdfRenderer } from './service';

/**
 * Makes the PDF of each sent diagram version (MOB-BODY-07): when a diagram is queued with its note,
 * sent on its own or corrected, and once after unlock for any version still without one. Runs on
 * the device while the store is open; the structured diagram is the record of truth, so a failed
 * render loses nothing and is tried again on the next change (at most a few times per session).
 */
export const MAX_ATTEMPTS = 3;

export interface PdfWorker {
  /** Renders every sent version that has no PDF yet; resolves when done. */
  run(): Promise<void>;
  stop(): void;
}

export function startPdfWorker(ctx: ServiceContext, render: PdfRenderer): PdfWorker {
  const attempts = new Map<string, number>();
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;

  const pass = async () => {
    const rows = await ctx.db.all<{ id: string }>(
      `SELECT id FROM body_diagram WHERE state IN ('queued', 'synced') AND rendered_attachment_id IS NULL ORDER BY updated_at`,
    );
    for (const { id } of rows) {
      if (stopped) return;
      const n = attempts.get(id) ?? 0;
      if (n >= MAX_ATTEMPTS) continue;
      attempts.set(id, n + 1);
      try {
        await renderPdf(ctx, id, render);
        attempts.delete(id);
      } catch {
        // Tried again on the next change; the diagram itself is unaffected.
      }
    }
  };

  const run = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await pass().catch(() => undefined);
      } while (again && !stopped);
    })().finally(() => {
      running = null;
    });
    return running;
  };

  const unsubscribe = ctx.db.onChange((tables) => {
    if (tables.has('body_diagram')) void run();
  });
  void run();
  return {
    run,
    stop() {
      stopped = true;
      unsubscribe();
    },
  };
}
