import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import type { CaseKind } from '@/core/api/types';
import type { ServiceContext } from '@/services/context';
import { checkSendState, checkStatus, type CheckStatus, type SendState } from './checkins';
import { emergencyContacts, emergencySent, type EmergencyContact } from './emergency';
import * as repo from './repo';

/**
 * What the visit safety screen and My Day show (MOB-SAFE-01..03), read from the encrypted store so
 * it works offline. Times are compared with the corrected clock (tech §3.2).
 */

export interface VisitView {
  check: repo.SafetyCheck;
  caseNumber: string | null;
  caseLabel: string | null;
  status: CheckStatus;
  send: { checkIn: SendState | null; checkOut: SendState | null };
  /** Location points recorded on the device and not yet sent. */
  pointsWaiting: number;
}

export interface EmergencyView {
  emergency: repo.Emergency;
  sent: boolean;
}

export interface SafetyOverview {
  open: VisitView | null;
  recent: VisitView[];
  contacts: EmergencyContact[];
  emergencies: EmergencyView[];
}

async function caseName(db: Sql, kind: CaseKind | null, id: string | null): Promise<{ caseNumber: string | null; caseLabel: string | null }> {
  if (!kind || !id) return { caseNumber: null, caseLabel: null };
  const c = await brief.getCase(db, kind, id);
  return { caseNumber: c?.data.caseNumber ?? null, caseLabel: c?.data.caseLabel ?? null };
}

async function visitView(db: Sql, check: repo.SafetyCheck, nowMs: number): Promise<VisitView> {
  const points = await repo.unsentPoints(db, check.id);
  return {
    check,
    ...(await caseName(db, check.caseKind, check.caseId)),
    status: checkStatus(check, nowMs),
    send: await checkSendState(db, check.id),
    pointsWaiting: points.length,
  };
}

export async function safetyOverview(ctx: Pick<ServiceContext, 'db' | 'clock'>, recentLimit = 10): Promise<SafetyOverview> {
  const nowMs = ctx.clock.now();
  const open = await repo.openCheck(ctx.db);
  const closed = (await repo.listChecks(ctx.db, recentLimit + 1)).filter((c) => c.state === 'closed').slice(0, recentLimit);
  const recent: VisitView[] = [];
  for (const c of closed) recent.push(await visitView(ctx.db, c, nowMs));
  const emergencies: EmergencyView[] = [];
  for (const e of await repo.listEmergencies(ctx.db, 5)) emergencies.push({ emergency: e, sent: await emergencySent(ctx.db, e.id) });
  return {
    open: open ? await visitView(ctx.db, open, nowMs) : null,
    recent,
    contacts: await emergencyContacts(ctx.db),
    emergencies,
  };
}

/** The open visit as a My Day task (MOB-CASE-01 pending work): overdue is urgent. */
export async function openVisitTask(ctx: Pick<ServiceContext, 'db' | 'clock'>): Promise<{
  label: string;
  detail: string;
  dueAt: string;
  urgent: boolean;
} | null> {
  const open = await repo.openCheck(ctx.db);
  if (!open) return null;
  const status = checkStatus(open, ctx.clock.now());
  const name = await caseName(ctx.db, open.caseKind, open.caseId);
  const label =
    status.phase === 'overdue'
      ? 'Visit check-out is overdue'
      : status.phase === 'due-soon'
        ? 'Visit ends soon: check out when you leave'
        : 'Visit in progress: check out when you leave';
  return {
    label,
    detail: [name.caseNumber, name.caseLabel].filter(Boolean).join(' · ') || 'Visit safety',
    dueAt: open.expectedEndAt,
    urgent: status.phase === 'overdue',
  };
}

/** Cases the worker can check in to: every case on the device, by case number. */
export async function checkInCases(db: Sql): Promise<{ kind: CaseKind; id: string; caseNumber: string; caseLabel: string; address: string | null }[]> {
  return (await brief.listCases(db))
    .map((c) => ({ kind: c.kind, id: c.id, caseNumber: c.data.caseNumber, caseLabel: c.data.caseLabel, address: c.data.visitAddress?.trim() || null }))
    .sort((a, b) => a.caseNumber.localeCompare(b.caseNumber));
}
