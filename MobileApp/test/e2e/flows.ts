import type { CaseKind } from '../../src/core/api/types';
import * as brief from '../../src/core/db/repos/briefcase';
import { textToRichNote, type ContactDraft } from '../../src/core/domain/contact-note-rules';
import type { UnlockedSession } from '../../src/runtime/session';
import * as visits from '../../src/services/contacts';
import type { LiveServer, Summary } from './live-server';

/** Shared steps for the end-to-end tests: what a worker does, and what CCWIS holds afterwards. */
export const MIN = 60_000;

export function summary(server: LiveServer): Promise<Summary> {
  return server.admin<Summary>('/summary');
}

export async function caseOnDevice(s: UnlockedSession, kind: CaseKind, label?: string) {
  const c = (await brief.listCases(s.db)).find((x) => x.kind === kind && (!label || x.data.caseLabel.startsWith(label)));
  if (!c) throw new Error(`no ${kind} case ${label ?? ''} on the device`);
  return c;
}

/** A complete visit as a worker fills it in: a CPS home visit, or a service-case home visit. */
export function visitDraft(s: UnlockedSession, kind: CaseKind, people: string[], opts: { startAgoMin?: number; notes?: string } = {}): ContactDraft {
  const now = s.clock.now();
  const start = opts.startAgoMin ?? 60;
  return {
    type: 'home-visit',
    purposes: kind === 'cps' ? ['cps'] : ['case-management'],
    occurredAt: new Date(now - start * MIN).toISOString(),
    endedAt: new Date(now - (start - 30) * MIN).toISOString(),
    location: '',
    locationCode: 'family-home',
    direction: 'initiated',
    completed: true,
    participantPersonIds: [people[0]!],
    subjectPersonIds: [people[1] ?? people[0]!],
    otherPersons: [],
    childSeenAlone: true,
    inResidence: kind === 'service' ? true : null,
    travelMinutes: 15,
    notes: textToRichNote(opts.notes ?? 'Home visit. Child seen alone.\n- Child appeared well'),
  };
}

/** Records and submits a visit on a case (saved and queued on the device; nothing sent yet). */
export async function recordVisit(s: UnlockedSession, kind: CaseKind, label?: string, opts: { startAgoMin?: number; notes?: string } = {}) {
  const c = await caseOnDevice(s, kind, label);
  const id = await visits.newVisit(s.ctx, kind, c.id);
  await visits.saveDraft(s.ctx, id, visitDraft(s, kind, c.data.people.map((p) => p.personId), opts));
  const r = await visits.submitVisit(s.ctx, id);
  if (!r.ok) throw new Error(`submit refused: ${JSON.stringify(r)}`);
  return { id, caseId: c.id, caseNumber: c.data.caseNumber };
}

/** The stand-in CCWIS's own record of a contact note (over HTTP, as the CCWIS web would show it). */
export async function serverAudit(server: LiveServer): Promise<{ action: string; entityId: string; deviceId: string | null; detail?: unknown }[]> {
  return (await server.admin<{ audit: { action: string; entityId: string; deviceId: string | null; detail?: unknown }[] }>('/audit')).audit;
}
