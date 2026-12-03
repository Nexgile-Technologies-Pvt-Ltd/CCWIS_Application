import type { Sql } from '@/core/db/driver';
import type { CommandResult } from '@/core/api/types';
import type { OutboxItem } from '@/core/db/repos/outbox';
import { register, type HandlerRegistry } from '@/core/sync/handlers';
import type { ErrorDetail, FormResponse } from '@/core/shared';
import * as assessments from './assessments/repo';
import * as signatures from './signatures/repo';

/**
 * What the device does when CCWIS answers a forms command (MOB-SYNC-03): applied stores CCWIS's
 * version and status; a refusal keeps the work on the device in Needs attention with CCWIS's messages.
 */

function errorsOf(result: CommandResult): ErrorDetail[] {
  const e = result.error;
  if (!e) return [{ code: result.result.toUpperCase(), message: result.result }];
  return e.details.length ? [...e.details] : [{ code: e.code, message: e.message }];
}

/** Later commands for the same record still open: only the last one settles the record. */
async function laterOpen(tx: Sql, item: OutboxItem): Promise<number> {
  const r = await tx.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM outbox WHERE record_id = ? AND seq > ? AND state IN ('queued', 'sending', 'attention')`,
    [item.recordId, item.seq],
  );
  return r?.n ?? 0;
}

const STATUSES: ReadonlySet<string> = new Set(['draft', 'submitted', 'returned', 'approved', 'completed']);
const statusOf = (v: unknown): assessments.ServerStatus | null =>
  typeof v === 'string' && STATUSES.has(v) ? (v as assessments.ServerStatus) : null;

export function registerFormsHandlers(registry: HandlerRegistry): void {
  register(registry, 'assessment.save', {
    async onApplied(tx, item, result, now) {
      if (!item.recordId || !result.record) return;
      const rec = await assessments.getAssessment(tx, item.recordId);
      if (!rec) return;
      const payload = (item.payload ?? {}) as { answers?: FormResponse; draft?: boolean };
      // CCWIS's create answers with the status it gave (draft, submitted or completed); a revise keeps it.
      const status = statusOf(result.record['status']) ?? (item.baseVersion === null ? (payload.draft ? 'draft' : 'submitted') : null);
      const resultText = typeof result.record['result'] === 'string' ? (result.record['result'] as string) : null;
      await assessments.markApplied(
        tx,
        rec.id,
        {
          version: result.record.version,
          status,
          result: resultText,
          sentAnswers: payload.answers ?? null,
          settled: rec.state === 'queued' && (await laterOpen(tx, item)) === 0,
        },
        now,
      );
    },
    async onAttention(tx, item, result, now) {
      if (!item.recordId) return;
      await assessments.setState(tx, item.recordId, 'attention', now, { errors: errorsOf(result) });
    },
  });

  register(registry, 'assessment.submit', {
    async onApplied(tx, item, result, now) {
      if (!item.recordId || !result.record) return;
      const rec = await assessments.getAssessment(tx, item.recordId);
      if (!rec) return;
      const resultText = typeof result.record['result'] === 'string' ? (result.record['result'] as string) : null;
      await assessments.markApplied(
        tx,
        rec.id,
        {
          version: result.record.version,
          status: statusOf(result.record['status']) ?? 'submitted',
          result: resultText,
          sentAnswers: null,
          settled: (await laterOpen(tx, item)) === 0,
        },
        now,
      );
    },
    async onAttention(tx, item, result, now) {
      if (!item.recordId) return;
      await assessments.setState(tx, item.recordId, 'attention', now, { errors: errorsOf(result) });
    },
  });

  register(registry, 'esign.sign', {
    async onApplied(tx, item, _result, now) {
      if (!item.recordId) return;
      await signatures.markSynced(tx, item.recordId, item.commandId, now);
    },
    async onAttention(tx, item, result, now) {
      if (!item.recordId) return;
      await signatures.markAttention(tx, item.recordId, item.commandId, errorsOf(result), now);
    },
  });
}
