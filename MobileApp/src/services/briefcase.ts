import * as brief from '@/core/db/repos/briefcase';
import * as contacts from '@/core/db/repos/contacts';
import * as meta from '@/core/db/repos/meta';
import * as outbox from '@/core/db/repos/outbox';
import { TransportError, type MobileApi } from '@/core/api/client';
import type { CaseKind, SearchHit } from '@/core/api/types';
import { homeForTask, type Point } from '@/core/domain/geo';
import { applyChanges } from '@/core/sync/pull';
import { dayOfMonth } from '@/core/util/time';
import { nowIso, type ServiceContext } from './context';
import { uiEvent } from './audit';
import { onFeaturesPulled } from '@/features/registry';
import { routes } from '@/features/routes';

/**
 * My Day and the briefcase (MOB-CASE-01..04, MOB-BRF-01, -02, -05). Everything here reads the
 * encrypted store, so it works offline; adding or removing a case and searching CCWIS are online calls.
 */

/** CCWIS's monthly-visit alert day (casework.visit-alert, packages/model/src/defaults/switches.ts). */
export const VISIT_ALERT_DAY = 20;

export type DueKind = 'response' | 'monthly-visit' | 'next';

export interface DueItem {
  key: string;
  kind: DueKind;
  label: string;
  /** Null for a monthly visit (due by the end of the month). */
  dueAt: string | null;
  overdue: boolean;
  /** Monthly visit from the alert day, or a response timer past due. */
  alert: boolean;
  caseKind: CaseKind;
  caseId: string;
  caseNumber: string;
  caseLabel: string;
  personId?: string;
  /** C19 (MOB-GEO-02): the home the task is at, when CCWIS knows where it is. */
  home?: Point | null;
}

export interface CaseCard {
  kind: CaseKind;
  id: string;
  caseNumber: string;
  caseLabel: string;
  statusLabel: string;
  pathway: string | null;
  /** The soonest due item on the case, for the list row. */
  due: DueItem | null;
  alertCount: number;
  warnings: number;
  refreshedAt: string;
  expiresAt: string;
  addedByWorker: boolean;
  removalPending: string | null;
  unsent: number;
  drafts: number;
}

export interface Figures {
  openCases: number;
  visitsDue: number;
  visitsOverdue: number;
  responseOpen: number;
  responseOverdue: number;
  approvalsWaiting: number;
  unsent: number;
  needsAttention: number;
}

export interface PendingTask {
  key: string;
  label: string;
  detail: string;
  href: string;
  caseKind: CaseKind | null;
  caseId: string | null;
  updatedAt: string;
}

export interface MyDay {
  cases: CaseCard[];
  due: DueItem[];
  tasks: PendingTask[];
  figures: Figures;
}

const caseKey = (kind: CaseKind, id: string) => `${kind}:${id}`;

/** The entity types CCWIS audits record views under (audit.viewed calls in apps/api/src/modules). */
export function caseEntityType(kind: CaseKind): string {
  return kind === 'cps' ? 'investigation.case' : 'casework.service-case';
}
export const PERSON_ENTITY_TYPE = 'person.person';

/** Due items of one case, soonest first (MOB-CASE-01). */
export function dueItems(c: brief.StoredCase, now: number, timeZone: string): DueItem[] {
  const d = c.data;
  const base = { caseKind: c.kind, caseId: c.id, caseNumber: d.caseNumber, caseLabel: d.caseLabel };
  const items: DueItem[] = [];
  for (const t of d.timers) {
    const overdue = t.overdue || Date.parse(t.dueAt) < now;
    // The CPS response timer is the face-to-face timer (investigation.face-to-face-types); others are due items.
    const kind: DueKind = c.kind === 'cps' && t.key.startsWith('face-to-face') ? 'response' : 'next';
    items.push({ ...base, key: `${c.kind}:${c.id}:timer:${t.key}`, kind, label: t.label, dueAt: t.dueAt, overdue, alert: overdue });
  }
  const names = new Map(d.people.map((p) => [p.personId, p.person ? `${p.person.givenName} ${p.person.familyName}` : 'Person']));
  const alertDay = dayOfMonth(now, timeZone) >= VISIT_ALERT_DAY;
  for (const v of d.visits ?? []) {
    if (v.visitedThisMonth) continue;
    items.push({
      ...base,
      key: `${c.kind}:${c.id}:visit:${v.personId}`,
      kind: 'monthly-visit',
      label: `Monthly visit: ${names.get(v.personId) ?? 'child in care'}`,
      dueAt: null,
      overdue: false,
      alert: v.alert ?? alertDay,
      personId: v.personId,
    });
  }
  if (d.nextDue && !items.some((i) => i.dueAt === d.nextDue!.dueAt && i.label === d.nextDue!.label)) {
    const overdue = Date.parse(d.nextDue.dueAt) < now;
    items.push({ ...base, key: `${c.kind}:${c.id}:next`, kind: 'next', label: d.nextDue.label, dueAt: d.nextDue.dueAt, overdue, alert: overdue });
  }
  return items.sort(compareDue);
}

/** Overdue and alerts first, then by due time; monthly visits (no time) after timed items. */
export function compareDue(a: DueItem, b: DueItem): number {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (a.alert !== b.alert) return a.alert ? -1 : 1;
  if (a.dueAt && b.dueAt) return a.dueAt.localeCompare(b.dueAt);
  if (a.dueAt) return -1;
  if (b.dueAt) return 1;
  return a.caseNumber.localeCompare(b.caseNumber);
}

async function unsentByCase(ctx: ServiceContext): Promise<Map<string, number>> {
  const rows = await ctx.db.all<{ case_kind: CaseKind; case_id: string; n: number }>(
    `SELECT case_kind, case_id, COUNT(*) AS n FROM outbox
     WHERE state IN ('queued', 'sending', 'attention') AND case_id IS NOT NULL AND type NOT IN ('record.viewed', 'ui.event')
     GROUP BY case_kind, case_id`,
  );
  return new Map(rows.map((r) => [caseKey(r.case_kind, r.case_id), r.n]));
}

/** My Day: open cases with what is due, pending work, and the worker's own figures (MOB-CASE-01, -02, -04). */
export async function myDay(ctx: ServiceContext): Promise<MyDay> {
  const now = ctx.clock.now();
  const [stored, unsent, unsentNotes, approvals, counts] = await Promise.all([
    brief.listCases(ctx.db),
    unsentByCase(ctx),
    contacts.listUnsentContacts(ctx.db),
    brief.listApprovals(ctx.db),
    outbox.counts(ctx.db),
  ]);
  const draftsByCase = new Map<string, number>();
  for (const n of unsentNotes) {
    if (n.state !== 'draft') continue;
    const k = caseKey(n.caseKind, n.caseId);
    draftsByCase.set(k, (draftsByCase.get(k) ?? 0) + 1);
  }
  const due: DueItem[] = [];
  const cases: CaseCard[] = stored.map((c) => {
    const items = dueItems(c, now, ctx.timeZone).map((i) => ({ ...i, home: homeForTask(c.data.people, i.personId) }));
    due.push(...items);
    const k = caseKey(c.kind, c.id);
    return {
      kind: c.kind,
      id: c.id,
      caseNumber: c.data.caseNumber,
      caseLabel: c.data.caseLabel,
      statusLabel: c.data.statusLabel,
      pathway: c.data.pathway,
      due: items[0] ?? null,
      alertCount: items.filter((i) => i.alert || i.overdue).length,
      warnings: c.data.warnings.length + c.data.people.reduce((n, p) => n + (p.alerts?.length ?? 0), 0),
      refreshedAt: c.refreshedAt,
      expiresAt: c.expiresAt,
      addedByWorker: c.addedByWorker,
      removalPending: c.removalPending,
      unsent: unsent.get(k) ?? 0,
      drafts: draftsByCase.get(k) ?? 0,
    };
  });
  cases.sort((a, b) => (a.due && b.due ? compareDue(a.due, b.due) : a.due ? -1 : b.due ? 1 : a.caseNumber.localeCompare(b.caseNumber)));
  due.sort(compareDue);

  const labelOf = new Map(stored.map((c) => [caseKey(c.kind, c.id), `${c.data.caseNumber} ${c.data.caseLabel}`]));
  const tasks: PendingTask[] = unsentNotes
    .filter((n) => n.state === 'draft' || n.state === 'attention')
    .map((n) => ({
      key: `contact:${n.id}`,
      label: n.state === 'draft' ? 'Visit note not submitted' : 'Visit note needs attention',
      detail: labelOf.get(caseKey(n.caseKind, n.caseId)) ?? 'Case no longer on this device',
      href: routes.visit(n.id),
      caseKind: n.caseKind,
      caseId: n.caseId,
      updatedAt: n.updatedAt,
    }));

  const visits = due.filter((i) => i.kind === 'monthly-visit');
  const response = due.filter((i) => i.kind === 'response');
  return {
    cases,
    due,
    tasks,
    figures: {
      openCases: stored.filter((c) => !c.removalPending).length,
      visitsDue: visits.length,
      visitsOverdue: visits.filter((v) => v.alert).length,
      responseOpen: response.length,
      responseOverdue: response.filter((r) => r.overdue).length,
      approvalsWaiting: approvals.filter((a) => !a.ownSubmission).length,
      unsent: counts.unsent,
      needsAttention: counts.attention,
    },
  };
}

/** Offline search of the cases on the device by name or case number (MOB-CASE-03). */
export async function searchOnDevice(ctx: ServiceContext, query: string): Promise<brief.StoredCase[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  return brief.searchCases(ctx.db, q);
}

export type OnlineSearch = { ok: true; hits: SearchHit[] } | { ok: false; message: string };

/** Search all of CCWIS within the worker's permissions, when online (MOB-CASE-03). */
export async function searchCcwis(ctx: ServiceContext, api: MobileApi, query: string): Promise<OnlineSearch> {
  const q = query.trim();
  if (q.length < 2) return { ok: true, hits: [] };
  try {
    const r = await api.search(q);
    if (r.available === false) return { ok: false, message: 'Search in CCWIS is not available right now.' };
    const held = new Set((await brief.listCases(ctx.db)).map((c) => c.id));
    // Not logged as a ui.event: a search names no record, and CCWIS refuses an audit event without an
    // entity id (API contract §8; audit.entity_id is not null), which left the event stuck in Needs
    // attention and blocked sign-out. CCWIS does not log searches either: "Lists and searches are not
    // logged" (SourceCode apps/api/src/modules/audit/audit.api.ts). The query reached CCWIS online.
    return { ok: true, hits: r.hits.map((h) => ({ ...h, onDevice: h.onDevice ?? held.has(h.id) })) };
  } catch (e) {
    return { ok: false, message: onlineMessage(e) };
  }
}

export type BriefcaseResult = { ok: true } | { ok: false; message: string };

/** Adds a case the server lets the worker read (MOB-BRF-02). CCWIS refuses restricted and sealed cases. */
export async function addCase(ctx: ServiceContext, api: MobileApi, kind: CaseKind, id: string): Promise<BriefcaseResult> {
  try {
    const c = await api.addToBriefcase(kind, id);
    const now = nowIso(ctx);
    await ctx.db.transaction(async (tx) => {
      await brief.upsertCase(tx, c, now, true);
      for (const n of c.contacts) await contacts.upsertServerContact(tx, n, c.kind, c.id, now);
    });
    ctx.db.touch('case_record', 'contact');
    await uiEvent(ctx, 'briefcase.add', caseEntityType(kind), id, { kind, id });
    return { ok: true };
  } catch (e) {
    return { ok: false, message: onlineMessage(e) };
  }
}

/**
 * Removes a case the worker added (MOB-BRF-02). Assigned cases stay while CCWIS assigns them
 * (MOB-BRF-01); a case with unsent work stays until it has gone (MOB-BRF-05).
 */
export async function removeCase(ctx: ServiceContext, api: MobileApi, kind: CaseKind, id: string): Promise<BriefcaseResult> {
  const c = await brief.getCase(ctx.db, kind, id);
  if (!c) return { ok: true };
  if (!c.addedByWorker) return { ok: false, message: 'This case is assigned to you, so it stays on the device while it is open.' };
  if (await outbox.caseHasUnsent(ctx.db, kind, id))
    return { ok: false, message: 'This case has work not yet sent to CCWIS. It can be removed once that work is sent.' };
  try {
    await api.removeFromBriefcase(kind, id);
  } catch (e) {
    if (!(e instanceof TransportError) || e.unreachable) return { ok: false, message: onlineMessage(e) };
    // CCWIS no longer lists it (404 or 403): removing the copy is still right.
  }
  await ctx.db.transaction(async (tx) => {
    await brief.deleteCase(tx, kind, id);
  });
  ctx.db.touch('case_record', 'contact');
  await uiEvent(ctx, 'briefcase.remove', caseEntityType(kind), id, { kind, id });
  return { ok: true };
}

/** "Refresh" on a case or My Day: a full pull now (MOB-CASE-02). The engine does this on its own too. */
export async function refreshFromCcwis(ctx: ServiceContext, api: MobileApi): Promise<BriefcaseResult> {
  try {
    const held = {
      cases: await brief.heldCaseVersions(ctx.db),
      contacts: await contacts.heldContactVersions(ctx.db),
      referenceData: await brief.heldRefVersions(ctx.db),
      forms: await brief.listForms(ctx.db),
    };
    const ch = await api.changes({ held });
    await applyChanges(ctx.db, ch, nowIso(ctx));
    await onFeaturesPulled(ctx.db);
    await meta.setMeta(ctx.db, 'last_sync_at', nowIso(ctx));
    return { ok: true };
  } catch (e) {
    return { ok: false, message: onlineMessage(e) };
  }
}

/** Messages for online-only actions (Project Documentation §8.7). */
export function onlineMessage(e: unknown): string {
  if (e instanceof TransportError) {
    if (e.unreachable) return 'CCWIS is not reachable. Try again when connected.';
    if (e.status === 401) return 'Sign in to continue.';
    if (e.status === 403) return e.body?.message ?? 'You do not have access to this.';
    if (e.status === 404) return e.body?.message ?? 'CCWIS could not find this.';
    if (e.status && e.status >= 500) return 'CCWIS could not take this yet. Try again.';
    return e.body?.message ?? 'CCWIS refused this.';
  }
  return 'Something went wrong. Try again.';
}
