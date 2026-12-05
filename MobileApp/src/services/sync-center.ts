import * as brief from '@/core/db/repos/briefcase';
import * as conflicts from '@/core/db/repos/conflicts';
import * as outbox from '@/core/db/repos/outbox';
import type { CaseKind, CommandType } from '@/core/api/types';
import { showsReference } from '@/core/sync/engine';
import { nowIso, type ServiceContext } from './context';

/**
 * The sync center (MOB-SYNC-01..06): every item sent and its outcome, with the reason and the fix
 * for items that need attention (Project Documentation §8.1 and §8.7; Spec, tech §12.1).
 */

export const COMMAND_LABELS: Readonly<Record<CommandType, string>> = {
  'contact.record': 'Visit note',
  'contact.update': 'Visit note correction',
  'contact.revise': 'Visit note addendum',
  'assessment.save': 'Assessment',
  'assessment.submit': 'Assessment for approval',
  'esign.sign': 'Signature',
  'body-diagram.save': 'Body diagram',
  'file.attach': 'File',
  'file.complete': 'File check',
  'file.annotate': 'Photo markup',
  'record.viewed': 'Record view (audit)',
  'ui.event': 'Screen action (audit)',
  'safety.check-in': 'Safety check-in',
  'safety.check-out': 'Safety check-out',
  'location.track': 'Location points',
  'inspection.save': 'Inspection',
};

export type ItemState = outbox.OutboxState;

export interface SyncItemView {
  commandId: string;
  type: CommandType;
  label: string;
  caseText: string | null;
  caseKind: CaseKind | null;
  caseId: string | null;
  recordId: string | null;
  state: ItemState;
  stateLabel: string;
  /** The CCWIS ID once applied (MOB-SYNC-03), for example the contact number. */
  ccwisId: string | null;
  /** What the worker sees: the reason, and what to do. */
  message: string | null;
  /** Field-level details from CCWIS (422). */
  details: { field: string; message: string }[];
  /** The reference to quote to support (after five attempts, or once it needs attention). */
  reference: string | null;
  attempts: number;
  capturedAt: string;
  updatedAt: string;
  /** Media held by low-bandwidth mode; "Send now" releases it (MOB-ATT-08). */
  held: boolean;
  audit: boolean;
  /** A 409: the worker chooses between versions (MOB-SYNC-05). */
  conflict: boolean;
}

const STATE_LABELS: Record<ItemState, string> = {
  queued: 'Waiting to send',
  sending: 'Sending',
  applied: 'In CCWIS',
  attention: 'Needs attention',
  superseded: 'Replaced by a newer version',
};

/** The worker's message for an item (Project Documentation §8.7). */
export function messageFor(i: outbox.OutboxItem): string | null {
  const code = i.lastError?.code ?? null;
  if (i.state === 'attention') {
    if (i.reason === 'access-lost') return 'You can no longer work on this case. Your supervisor has your note.';
    if (i.reason === 'idempotency-mismatch' || code === 'IDEMPOTENCY_MISMATCH') return 'This item needs support. Your work is safe on this device.';
    if (i.reason === 'conflict') return 'Someone changed this record in CCWIS while you were offline. Choose which version to keep.';
    const server = i.lastError?.message;
    if (i.reason === 'forbidden') return server ? `${server} Your work is safe on this device.` : 'CCWIS did not allow this. Your work is safe on this device.';
    if (i.reason === 'not-found') return server ? `${server} Your work is safe on this device.` : 'CCWIS could not find the record. Your work is safe on this device.';
    return server ? `${server} Open it to fix it and send again.` : 'CCWIS refused this. Open it to fix it and send again.';
  }
  if (i.state === 'queued' || i.state === 'sending') {
    if (!code) return null;
    if (code === 'NETWORK' || code === 'TIMEOUT') return 'Saved on this device. It will send when CCWIS is reachable.';
    if (code === 'HTTP_401' || code === 'UNAUTHENTICATED') return 'Sign in to send your work.';
    return 'CCWIS could not take this yet. It will try again.';
  }
  return null;
}

function ccwisIdOf(i: outbox.OutboxItem): string | null {
  const r = i.result as { record?: { id?: string; contactNumber?: string } } | null;
  return r?.record?.contactNumber ?? r?.record?.id ?? null;
}

function detailsOf(i: outbox.OutboxItem): { field: string; message: string }[] {
  const e = i.lastError as { details?: readonly { path?: string; field?: string; message: string }[] } | null;
  return (e?.details ?? []).map((d) => ({ field: d.field ?? d.path ?? '', message: d.message }));
}

function referenceOf(i: outbox.OutboxItem): string | null {
  if (!showsReference(i)) return null;
  const e = i.lastError as { correlationId?: string } | null;
  return e?.correlationId ?? i.correlationId ?? i.commandId;
}

export async function listItems(ctx: ServiceContext, opts: { lowBandwidth: boolean; includeAudit?: boolean; limit?: number }): Promise<SyncItemView[]> {
  const [items, cases] = await Promise.all([outbox.listWorkItems(ctx.db, opts.limit ?? 500), brief.listCases(ctx.db)]);
  const caseText = new Map(cases.map((c) => [`${c.kind}:${c.id}`, `${c.data.caseNumber} ${c.data.caseLabel}`]));
  return items
    .filter((i) => opts.includeAudit || (i.type !== 'record.viewed' && i.type !== 'ui.event'))
    .map((i) => ({
      commandId: i.commandId,
      type: i.type,
      label: COMMAND_LABELS[i.type] ?? i.type,
      caseText: i.caseKind && i.caseId ? (caseText.get(`${i.caseKind}:${i.caseId}`) ?? 'Case no longer on this device') : null,
      caseKind: i.caseKind,
      caseId: i.caseId,
      recordId: i.recordId,
      state: i.state,
      stateLabel: STATE_LABELS[i.state],
      ccwisId: i.state === 'applied' ? ccwisIdOf(i) : null,
      message: messageFor(i),
      details: i.state === 'attention' ? detailsOf(i) : [],
      reference: i.state === 'applied' ? null : referenceOf(i),
      attempts: i.attempts,
      capturedAt: i.capturedAt,
      updatedAt: i.updatedAt,
      held: opts.lowBandwidth && i.state === 'queued' && i.media && !i.sendNow,
      audit: i.type === 'record.viewed' || i.type === 'ui.event',
      conflict: i.state === 'attention' && i.reason === 'conflict',
    }));
}

export async function openConflicts(ctx: ServiceContext): Promise<conflicts.ConflictRecord[]> {
  return conflicts.listOpenConflicts(ctx.db);
}

/** Low-bandwidth mode: send held media now, one item or all (MOB-ATT-08, MOB-SYNC-06). */
export async function sendHeldNow(ctx: ServiceContext, commandIds: readonly string[] | 'all-media'): Promise<void> {
  await outbox.setSendNow(ctx.db, commandIds, nowIso(ctx));
  ctx.db.touch('outbox');
  ctx.requestSync?.('submit');
}
