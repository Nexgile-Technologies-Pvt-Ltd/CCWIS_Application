import type { Database, Sql } from '../db/driver';
import * as brief from '../db/repos/briefcase';
import * as contacts from '../db/repos/contacts';
import * as meta from '../db/repos/meta';
import { caseHasUnsent } from '../db/repos/outbox';
import type { MobileApi } from '../api/client';
import type { BootstrapResponse, BriefcaseCase, BriefcaseResponse, ChangesResponse } from '../api/types';

/**
 * Pulling from CCWIS (Spec, tech §5 and §6.7; MOB-BRF-01..05, MOB-CASE-02, MOB-NOTE-01). The server
 * decides which cases are eligible; the device keeps a case it may no longer hold only until its
 * unsynced work has gone (MOB-BRF-05), and never overwrites a draft with a server copy.
 */

export async function applyBootstrap(db: Sql, b: BootstrapResponse): Promise<void> {
  await meta.setMeta(db, 'user_id', b.session.userId);
  await meta.setMeta(db, 'user_name', b.session.displayName);
  await meta.setMeta(db, 'agency_name', b.session.agencyName);
  await meta.setMeta(db, 'time_zone', b.session.timeZone);
  await meta.setMetaJson(db, 'roles', b.session.roles);
  await meta.setMetaJson(db, 'permissions', b.session.permissions);
  await meta.setMetaJson(db, 'settings', b.settings);
  await meta.setMetaJson(db, 'conflict_rules', b.conflictRules ?? []);
  await meta.setMeta(db, 'minimum_app_version', b.minimumAppVersion);
  await meta.setMeta(db, 'device_status', b.device.status);
}

async function storeCase(tx: Sql, c: BriefcaseCase, now: string, addedByWorker = false): Promise<void> {
  await brief.upsertCase(tx, c, now, addedByWorker);
  for (const n of c.contacts) await contacts.upsertServerContact(tx, n, c.kind, c.id, now);
}

/** Removes a case the server no longer lets the worker hold, after its unsynced work has gone. */
async function removeOrHold(tx: Sql, kind: BriefcaseCase['kind'], id: string, reason: string): Promise<void> {
  if (await caseHasUnsent(tx, kind, id)) await brief.markCaseForRemoval(tx, kind, id, reason);
  else await brief.deleteCase(tx, kind, id);
}

/** Full snapshot (GET /mobile/briefcase), at sign-in and on "Refresh" (MOB-BRF-01). */
export async function applyBriefcase(db: Database, snap: BriefcaseResponse, now: string): Promise<void> {
  await db.transaction(async (tx) => {
    const keep = new Set(snap.cases.map((c) => `${c.kind}:${c.id}`));
    for (const c of snap.cases) await storeCase(tx, c, now);
    for (const held of await brief.listCases(tx)) {
      if (!keep.has(`${held.kind}:${held.id}`) && !held.addedByWorker) await removeOrHold(tx, held.kind, held.id, 'no-longer-eligible');
    }
    await brief.replaceApprovals(tx, snap.approvals);
    await brief.replaceNotifications(tx, snap.notifications);
    for (const t of snap.referenceData ?? []) await brief.upsertRefData(tx, t, now);
    for (const f of snap.forms ?? []) await brief.upsertForm(tx, f, now);
    await meta.setMeta(tx, 'last_briefcase_at', now);
  });
  db.touch('case_record', 'contact', 'approval_item', 'notification', 'ref_data', 'form_definition');
}

export async function refreshBriefcase(db: Database, api: MobileApi, now: string): Promise<BriefcaseResponse> {
  const snap = await api.briefcase();
  await applyBriefcase(db, snap, now);
  return snap;
}

/** POST /mobile/changes with every version the device holds (Spec, tech §6.7). */
export async function pullChanges(db: Database, api: MobileApi, now: string): Promise<ChangesResponse> {
  const held = {
    cases: await brief.heldCaseVersions(db),
    contacts: await contacts.heldContactVersions(db),
    referenceData: await brief.heldRefVersions(db),
    forms: await brief.listForms(db),
  };
  const ch = await api.changes({ held });
  await applyChanges(db, ch, now);
  return ch;
}

export async function applyChanges(db: Database, ch: ChangesResponse, now: string): Promise<void> {
  await db.transaction(async (tx) => {
    for (const c of ch.cases) await storeCase(tx, c, now);
    for (const r of ch.removedCases) await removeOrHold(tx, r.kind, r.id, r.reason);
    for (const n of ch.contacts) await contacts.upsertServerContact(tx, n, n.caseKind, n.caseId, now);
    for (const id of ch.removedContacts) {
      const c = await contacts.getContact(tx, id);
      if (c && c.state === 'synced') await contacts.deleteContact(tx, id);
    }
    for (const t of ch.referenceData) await brief.upsertRefData(tx, t, now);
    for (const f of ch.forms ?? []) await brief.upsertForm(tx, f, now);
    if (ch.approvals) await brief.replaceApprovals(tx, ch.approvals);
    if (ch.notifications) await brief.replaceNotifications(tx, ch.notifications);
    // Cases waiting for removal go once their unsynced work has gone (MOB-BRF-05).
    for (const held of await brief.listCases(tx)) {
      if (held.removalPending && !(await caseHasUnsent(tx, held.kind, held.id))) await brief.deleteCase(tx, held.kind, held.id);
    }
    // Synced notes past the history window are removed (Spec, tech §5.4).
    const settings = await meta.getMetaJson<{ historyDays?: number }>(tx, 'settings');
    const days = settings?.historyDays ?? 90;
    await contacts.pruneHistory(tx, new Date(Date.parse(now) - days * 86400000).toISOString());
  });
  db.touch('case_record', 'contact', 'approval_item', 'notification', 'ref_data', 'form_definition');
}
