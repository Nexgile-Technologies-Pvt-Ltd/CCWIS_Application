import * as brief from '@/core/db/repos/briefcase';
import * as contacts from '@/core/db/repos/contacts';
import * as outbox from '@/core/db/repos/outbox';
import type { CaseKind, CasePerson } from '@/core/api/types';
import { richNoteText } from '@/core/domain/contact-note-schema';
import { dueItems, type DueItem } from './briefcase';
import type { ServiceContext } from './context';

/**
 * Read-only case and person summaries from the encrypted store (MOB-SUM-01..05). Labels come from
 * the CCWIS code tables held on the device (MOB-BRF-04); an unknown code shows as itself.
 */

export type Labels = (table: string, key: string | null | undefined) => string;

export async function labels(ctx: ServiceContext, tables: readonly string[]): Promise<Labels> {
  const maps = new Map<string, Map<string, string>>();
  for (const t of tables) {
    const ref = await brief.getRefData(ctx.db, t);
    maps.set(t, new Map((ref?.values ?? []).map((v) => [v.key, v.label])));
  }
  return (table, key) => (key ? (maps.get(table)?.get(key) ?? key) : '');
}

export interface NoteRow {
  id: string;
  title: string;
  occurredAt: string | null;
  author: string;
  state: contacts.ContactState;
  contactNumber: string | null;
  pinned: boolean;
  excerpt: string;
  addenda: number;
  completed: boolean | null;
}

export interface CaseSummaryData {
  stored: brief.StoredCase;
  due: DueItem[];
  notes: NoteRow[];
  unsent: number;
  labels: Labels;
  now: number;
}

const NOTE_TABLES = ['contact-type', 'contact-purpose', 'contact-location', 'person-role', 'case-member-role', 'participant-role', 'relationship-type', 'maltreatment-type'];

export async function caseSummary(ctx: ServiceContext, kind: CaseKind, id: string): Promise<CaseSummaryData | null> {
  const stored = await brief.getCase(ctx.db, kind, id);
  if (!stored) return null;
  const now = ctx.clock.now();
  const [list, lab, unsentRows] = await Promise.all([
    contacts.listContacts(ctx.db, kind, id),
    labels(ctx, NOTE_TABLES),
    outbox.listByState(ctx.db, ['queued', 'sending', 'attention']),
  ]);
  const notes: NoteRow[] = list.map((c) => {
    const n = c.server;
    const d = c.draft;
    const type = d?.type ?? n?.type ?? null;
    const text = d?.notes ? richNoteText(d.notes) : n ? (n.narrative || (n.notes ? richNoteText(n.notes) : '')) : '';
    return {
      id: c.id,
      title: type ? lab('contact-type', type) : 'Visit note',
      occurredAt: d?.occurredAt ?? n?.occurredAt ?? c.occurredAt,
      author: n?.author.name ?? ctx.userName,
      state: c.state,
      contactNumber: c.contactNumber,
      pinned: n?.pinned ?? false,
      excerpt: text.length > 160 ? `${text.slice(0, 157)}…` : text,
      addenda: n?.addenda.length ?? 0,
      completed: d?.completed ?? n?.completed ?? null,
    };
  });
  const unsent = unsentRows.filter((i) => i.caseKind === kind && i.caseId === id && i.type !== 'record.viewed' && i.type !== 'ui.event').length;
  return { stored, due: dueItems(stored, now, ctx.timeZone), notes, unsent, labels: lab, now };
}

export interface PersonSummaryData {
  person: CasePerson;
  cases: { kind: CaseKind; id: string; caseNumber: string; caseLabel: string; roles: string[] }[];
  labels: Labels;
  now: number;
}

export async function personSummary(ctx: ServiceContext, personId: string): Promise<PersonSummaryData | null> {
  const memberships = await brief.casesOfPerson(ctx.db, personId);
  let person: CasePerson | null = null;
  const cases: PersonSummaryData['cases'] = [];
  for (const m of memberships) {
    const c = await brief.getCase(ctx.db, m.kind, m.id);
    if (!c) continue;
    const p = c.data.people.find((x) => x.personId === personId);
    if (p && (!person || (p.addresses?.length ?? 0) + (p.alerts?.length ?? 0) > (person.addresses?.length ?? 0) + (person.alerts?.length ?? 0))) person = p;
    cases.push({ kind: c.kind, id: c.id, caseNumber: c.data.caseNumber, caseLabel: c.data.caseLabel, roles: p?.roles.slice() ?? m.roles });
  }
  if (!person) return null;
  return { person, cases, labels: await labels(ctx, NOTE_TABLES), now: ctx.clock.now() };
}

/** Role labels: CPS cases use person-role, service cases case-member-role (CCWIS code tables). */
export function roleLabel(lab: Labels, kind: CaseKind, role: string): string {
  const primary = kind === 'cps' ? 'person-role' : 'case-member-role';
  const l = lab(primary, role);
  if (l !== role) return l;
  const alt = lab(kind === 'cps' ? 'case-member-role' : 'person-role', role);
  return alt !== role ? alt : lab('participant-role', role);
}
