import { TransportError, type MobileApi } from '@/core/api/client';
import type { ApprovalRow } from '@/core/api/types';
import * as brief from '@/core/db/repos/briefcase';
import { addAudit } from '@/core/db/repos/audit';
import { getMetaJson } from '@/core/db/repos/meta';
import type { ErrorDetail } from '@/core/shared';
import { recordViewed } from '@/services/audit';
import { nowIso, type ServiceContext } from '@/services/context';
import { DecideBody } from '../schemas/approval';

/**
 * The supervisor's approval inbox (MOB-APPR-01, MOB-APPR-02; MA1). The inbox comes with every sync and
 * stays readable offline (core: approval_item, refreshed by the briefcase and changes pulls). A decision
 * is never queued: approve or return is an online call to CCWIS's POST /work/approvals/:id/decide with
 * the item's version, because CCWIS re-checks the item as it stands (Spec, tech §6.3; API contract §8.2).
 */

/** CCWIS's messages (workflow/internal/approval-rules.ts assertMayDecide, approval.service.ts decide). */
export const APPROVAL_MESSAGES = {
  returnNote: 'Say what needs to change before returning it.',
  ownSubmission: 'You cannot approve something you submitted.',
  /** Shown beside the disabled buttons offline (MOB-APPR-02). */
  offline: 'Approve and return need a connection to CCWIS. The inbox stays readable offline.',
  noPermission: 'You do not have permission to decide approvals.',
  /** Spec, tech §12.1. */
  signIn: 'Sign in to send your work.',
  serverError: 'CCWIS could not take this yet. Try again.',
} as const;

export interface InboxItem extends ApprovalRow {
  /** CCWIS's "24 hour approval" flag (`within`, approval-urgency.ts) or a due time already passed. */
  readonly urgent: boolean;
  /** When the decision is needed: the 24-hour deadline, else the item's due time. */
  readonly decideBy: string | null;
  readonly overdue: boolean;
}

function toItem(row: ApprovalRow, now: number): InboxItem {
  const decideBy = row.within?.by ?? row.dueAt ?? null;
  const overdue = !!decideBy && Date.parse(decideBy) < now;
  return { ...row, urgent: !!row.within || overdue, decideBy, overdue };
}

/** MOB-APPR-01: the inbox on the device, urgent items first, then oldest first. */
export async function listInbox(ctx: ServiceContext): Promise<InboxItem[]> {
  const now = ctx.clock.now();
  const rows = (await brief.listApprovals(ctx.db)).map((r) => toItem(r, now));
  return rows.sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    const da = a.decideBy ? Date.parse(a.decideBy) : Infinity;
    const db = b.decideBy ? Date.parse(b.decideBy) : Infinity;
    if (da !== db) return da - db;
    return a.submittedAt.localeCompare(b.submittedAt);
  });
}

export async function inboxCounts(ctx: ServiceContext): Promise<{ total: number; urgent: number }> {
  const items = await listInbox(ctx);
  return { total: items.length, urgent: items.filter((i) => i.urgent).length };
}

/** Whether this user may decide approvals at all (the inbox route's permission, work.controller.ts). */
export async function canDecideApprovals(ctx: ServiceContext): Promise<boolean> {
  const perms = await getMetaJson<Record<string, string>>(ctx.db, 'permissions');
  return perms?.['workflow.approval.decide'] === 'use';
}

/** MOB-APPR-02: opens an item read-only; the view is audited like any record view (TA652). */
export async function openItem(ctx: ServiceContext, id: string): Promise<InboxItem | null> {
  const row = await brief.getApproval(ctx.db, id);
  if (!row) return null;
  await recordViewed(ctx, 'approval', id);
  return toItem(row, ctx.clock.now());
}

export interface ActionState {
  enabled: boolean;
  reason: string | null;
}

/**
 * What the screen shows on each button (MOB-APPR-02: "Offline, the buttons are disabled with the reason
 * shown"). CCWIS still decides: these checks only give fast feedback.
 */
export function decisionState(item: Pick<ApprovalRow, 'ownSubmission'>, online: boolean, permitted: boolean): { approve: ActionState; return: ActionState } {
  const blocked = !permitted ? APPROVAL_MESSAGES.noPermission : !online ? APPROVAL_MESSAGES.offline : null;
  return {
    approve: blocked
      ? { enabled: false, reason: blocked }
      : item.ownSubmission
        ? { enabled: false, reason: APPROVAL_MESSAGES.ownSubmission }
        : { enabled: true, reason: null },
    return: blocked ? { enabled: false, reason: blocked } : { enabled: true, reason: null },
  };
}

export type DecideFailure = 'invalid' | 'offline' | 'auth' | 'conflict' | 'forbidden' | 'gone' | 'error';
export type DecideResult =
  | { ok: true; decision: 'approve' | 'return' }
  | { ok: false; reason: DecideFailure; message: string; errors: ErrorDetail[]; correlationId?: string };

/**
 * MOB-APPR-02: approve, or return with a note, as an online call. On success the item leaves the
 * device's inbox and a sync is asked for, so the case and inbox refresh. Offline nothing is queued: the
 * worker is told the decision needs a connection.
 */
export async function decide(
  ctx: ServiceContext,
  api: Pick<MobileApi, 'decideApproval'>,
  id: string,
  decision: 'approve' | 'return',
  note?: string,
): Promise<DecideResult> {
  const row = await brief.getApproval(ctx.db, id);
  if (!row) return { ok: false, reason: 'gone', message: 'Approval not found', errors: [] };
  const parsed = DecideBody.safeParse({ decision, ...(note !== undefined ? { note } : {}) });
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => ({ field: i.path.join('.'), code: 'INVALID', message: i.message }));
    return { ok: false, reason: 'invalid', message: 'Check the highlighted fields.', errors };
  }
  const text = parsed.data.note?.trim() || undefined;
  if (decision === 'return' && !text)
    return {
      ok: false,
      reason: 'invalid',
      message: APPROVAL_MESSAGES.returnNote,
      errors: [{ field: 'note', code: 'REQUIRED', message: APPROVAL_MESSAGES.returnNote }],
    };
  if (decision === 'approve' && row.ownSubmission)
    return { ok: false, reason: 'forbidden', message: APPROVAL_MESSAGES.ownSubmission, errors: [] };
  try {
    await api.decideApproval(row, decision, text);
  } catch (e) {
    const failed = await failure(ctx, id, e);
    return failed;
  }
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await brief.removeApproval(tx, id);
    // Ids and codes only (MOB-SEC-05); CCWIS keeps the decision and its note in its own audit.
    await addAudit(tx, { event: `approval.${decision}`, entityType: row.subjectType ?? 'approval', entityId: row.subjectId ?? id, at: now });
  });
  ctx.db.touch('approval_item', 'local_audit');
  ctx.requestSync?.('submit');
  return { ok: true, decision };
}

async function failure(ctx: ServiceContext, id: string, e: unknown): Promise<DecideResult & { ok: false }> {
  if (!(e instanceof TransportError)) return { ok: false, reason: 'error', message: APPROVAL_MESSAGES.serverError, errors: [] };
  const body = e.body;
  const base = { errors: [...(body?.details ?? [])], correlationId: e.correlationId };
  if (e.unreachable) return { ok: false, reason: 'offline', message: APPROVAL_MESSAGES.offline, errors: [] };
  if (e.status === 401) return { ok: false, reason: 'auth', message: APPROVAL_MESSAGES.signIn, errors: [] };
  if (e.status === 409) {
    ctx.requestSync?.('submit');
    return { ok: false, reason: 'conflict', message: body?.message ?? 'Someone else changed this item. Reload it.', ...base };
  }
  if (e.status === 404 || body?.code === 'INVALID_TRANSITION') {
    // Decided elsewhere or gone: it leaves the device's inbox now; the next sync confirms.
    await brief.removeApproval(ctx.db, id);
    ctx.db.touch('approval_item');
    ctx.requestSync?.('submit');
    return { ok: false, reason: 'gone', message: body?.message ?? 'Approval not found', ...base };
  }
  if (e.status === 403) return { ok: false, reason: 'forbidden', message: body?.message ?? APPROVAL_MESSAGES.noPermission, ...base };
  if (e.status === 422) return { ok: false, reason: 'invalid', message: body?.message ?? 'Check the highlighted fields.', ...base };
  return { ok: false, reason: 'error', message: APPROVAL_MESSAGES.serverError, ...base };
}
