import type { BriefcaseCase, CaseKind, ContactNote, MonthlyVisit, NotificationRow, ApprovalRow } from '../../../src/core/api/types';
import { evaluate } from '../../../src/core/shared';
import { dayOfMonth, monthKey, toZonedIso } from '../../../src/core/util/time';
import { CONTACT_VISIT_RULES } from '../../../../SourceCode/packages/model/src/defaults/contacts';
import { VISIT_ALERT } from '../../../../SourceCode/packages/model/src/defaults/switches';
import { contactNoteSettings, contactPurposesFor, requiredContactFields } from './codes';
import type { FakeCase, FakeContact, FakeState, FakeUser } from './state';

/**
 * Builds the mobile views from the fake server's state (API contract §6–§7). Eligibility is the
 * server's (Spec, tech §5.1): a CPS case when the user is its worker, it is open and not restricted;
 * a service case when the user is its family worker, it is open and not sealed.
 */
export function isAssigned(c: FakeCase, userId: string): boolean {
  if (c.status !== 'open') return false;
  if (c.kind === 'cps' && c.restricted) return false;
  if (c.kind === 'service' && c.sealed) return false;
  return c.workerId === userId;
}

/** Cases a user may read: their own, and those they supervise (for the briefcase add flow). */
export function mayRead(c: FakeCase, userId: string): boolean {
  if (c.kind === 'cps' && c.restricted && c.workerId !== userId) return false;
  if (c.kind === 'service' && c.sealed) return false;
  return c.workerId === userId || c.supervisorId === userId;
}

export function inBriefcase(c: FakeCase, userId: string): boolean {
  if (c.removedBy.includes(userId)) return false;
  if (isAssigned(c, userId)) return true;
  // Restricted and sealed cases never go offline (MOB-BRF-02).
  if ((c.kind === 'cps' && c.restricted) || (c.kind === 'service' && c.sealed)) return false;
  return c.addedBy.includes(userId) && c.status === 'open' && mayRead(c, userId);
}

/** Commands may write to a case the user is assigned to (or added and still may read). */
export function mayWrite(c: FakeCase, userId: string): boolean {
  return isAssigned(c, userId) || (c.addedBy.includes(userId) && c.status === 'open' && mayRead(c, userId));
}

export function findCase(s: FakeState, kind: CaseKind, id: string): FakeCase | undefined {
  return s.cases.find((c) => c.kind === kind && c.id === id);
}

export function userById(s: FakeState, id: string): FakeUser | undefined {
  return s.users.find((u) => u.id === id);
}

export function contactView(s: FakeState, row: FakeContact, viewerId: string, now: number): ContactNote {
  const author = userById(s, row.createdBy);
  const addenda = s.contacts
    .filter((a) => a.addendumOf === row.id && !a.deleted)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((a) => ({
      id: a.id,
      narrative: a.narrative,
      createdAt: a.createdAt,
      createdBy: a.createdBy,
      ...(userById(s, a.createdBy) ? { authorName: userById(s, a.createdBy)!.displayName } : {}),
    }));
  const { caseKind: _k, caseId: _c, contactNumber, editableUntil, addendumOf: _a, deleted: _d, ...rest } = row;
  return {
    ...rest,
    contactId: contactNumber ?? '',
    author: { name: author?.displayName ?? 'Unknown', unit: author?.unit ?? null, roles: author?.roles ?? [] },
    editable: row.createdBy === viewerId && Date.parse(editableUntil) > now,
    addenda,
  };
}

export function caseContacts(s: FakeState, c: FakeCase, now: number): FakeContact[] {
  const from = now - s.settings.historyDays * 86_400_000;
  return s.contacts.filter(
    (x) => x.caseKind === c.kind && x.caseId === c.id && !x.addendumOf && !x.deleted && Date.parse(x.occurredAt) >= from,
  );
}

function countsAsVisit(type: string): boolean {
  return evaluate(CONTACT_VISIT_RULES, { type }).outputs[0]?.['countsAsVisit'] === true;
}

/** CCWIS monthlyVisits (apps/api/src/modules/casework/internal/contact.service.ts): participants only; alert from the alert day. */
function visits(s: FakeState, c: FakeCase, now: number): MonthlyVisit[] {
  const month = monthKey(now, s.timeZone);
  const alertDay = Number(evaluate(VISIT_ALERT, { setting: 'alert-day' }).outputs[0]?.['value'] ?? 0);
  const day = dayOfMonth(now, s.timeZone);
  return c.inCarePersonIds.map((personId) => {
    const seen = s.contacts.filter(
      (x) =>
        x.caseKind === 'service' &&
        x.caseId === c.id &&
        !x.addendumOf &&
        !x.deleted &&
        x.completed &&
        countsAsVisit(x.type) &&
        x.participantPersonIds.includes(personId),
    );
    const thisMonth = seen.filter((x) => monthKey(Date.parse(x.occurredAt), s.timeZone) === month);
    const last = seen.map((x) => x.occurredAt).sort().pop() ?? null;
    return {
      personId,
      month,
      visitedThisMonth: thisMonth.length > 0,
      inResidenceThisMonth: thisMonth.some((x) => x.inResidence === true),
      lastVisitAt: last,
      alert: thisMonth.length === 0 && alertDay > 0 && day >= alertDay,
    };
  });
}

/** CCWIS increment 214: `documents.category-person-photo.access` at read or above. */
export function mayViewPersonPhotos(s: FakeState, userId: string): boolean {
  const level = userById(s, userId)?.permissions['documents.category-person-photo.access'];
  return level === 'read' || level === 'use' || level === 'full';
}

export function caseView(s: FakeState, c: FakeCase, viewerId: string, now: number): BriefcaseCase {
  const worker = c.workerId ? userById(s, c.workerId) : undefined;
  const supervisor = c.supervisorId ? userById(s, c.supervisorId) : undefined;
  const purposes = s.referenceData.find((t) => t.key === 'contact-purpose')?.values.map((v) => v.key) ?? [];
  return {
    kind: c.kind,
    id: c.id,
    version: c.version,
    caseNumber: c.caseNumber,
    caseLabel: c.caseLabel,
    status: c.status,
    statusLabel: c.statusLabel,
    pathway: c.pathway,
    worker: worker ? { id: worker.id, name: worker.displayName, phone: worker.phone, phoneExtension: worker.phoneExtension } : null,
    supervisor: supervisor ? { id: supervisor.id, name: supervisor.displayName, phone: supervisor.phone, phoneExtension: supervisor.phoneExtension } : null,
    startedAt: c.startedAt,
    nextDue: c.nextDue,
    // A person photo only for a viewer granted the person-photo category (person-photo.ts photoOf).
    people: mayViewPersonPhotos(s, viewerId) ? c.people : c.people.map((p) => (p.photoDocumentId ? { ...p, photoDocumentId: null } : p)),
    contacts: caseContacts(s, c, now).map((x) => contactView(s, x, viewerId, now)),
    contactSettings: { required: requiredContactFields(), ...contactNoteSettings() },
    contactPurposes: contactPurposesFor(c.kind, purposes),
    timers: c.timers.map((t) => ({ ...t, overdue: Date.parse(t.dueAt) < now })),
    intakeSummary: c.intakeSummary,
    relatedReports: c.relatedReports,
    warnings: c.warnings,
    expiresAt: toZonedIso(now + s.settings.offlineWindowHours * 3_600_000, s.timeZone),
    ...(c.kind === 'service' ? { visits: visits(s, c, now) } : { reportReceivedAt: c.reportReceivedAt }),
    visitAddress: c.visitAddress,
    ...(c.extra as object),
  };
}

export function approvalsFor(s: FakeState, userId: string): ApprovalRow[] {
  return s.approvals
    .filter((a) => a.assigneeId === userId && a.status === 'pending')
    .map(({ assigneeId: _a, submittedById, status: _s, decidedAt: _d, decisionNote: _n, ...row }) => ({ ...row, ownSubmission: submittedById === userId }));
}

export function notificationsFor(s: FakeState, userId: string): NotificationRow[] {
  return s.notifications.filter((n) => n.userId === userId).map(({ userId: _u, ...row }) => row);
}
