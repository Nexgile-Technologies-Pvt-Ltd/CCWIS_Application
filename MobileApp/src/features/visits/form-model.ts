import type { BriefcaseCase, CaseKind, CodeValue } from '@/core/api/types';
import { draftNarrative, missingRequired, type ContactDraft } from '@/core/domain/contact-note-rules';
import { fromZonedWallClock, toZonedIso, zonedParts } from '@/core/util/time';
import { personName } from './labels';

/**
 * The visit form's model (MOB-VIS-01, -04, -06), plain TypeScript so it runs in Node tests. It turns
 * the case, the code tables and the draft into what the screen shows, and the worker's input back
 * into the draft the services save.
 */

export interface CodeOption {
  readonly key: string;
  readonly label: string;
}

/** Code tables the form uses (MOB-BRF-04). Missing tables are empty lists. */
export interface FormCodes {
  readonly 'contact-type': readonly CodeValue[];
  readonly 'contact-purpose': readonly CodeValue[];
  readonly 'contact-location': readonly CodeValue[];
  readonly 'contact-direction': readonly CodeValue[];
  readonly 'contact-source': readonly CodeValue[];
  /** Role labels: CPS participants use participant-role; service members case-member-role (web case pages). */
  readonly roles: readonly CodeValue[];
}

export const FORM_CODE_KEYS = ['contact-type', 'contact-purpose', 'contact-location', 'contact-direction', 'contact-source'] as const;

/** The role code table each case kind's people use (case-contacts.component.ts, contacts-section.component.ts). */
export function roleTableKey(kind: CaseKind): string {
  return kind === 'cps' ? 'participant-role' : 'case-member-role';
}

export function labelOf(values: readonly CodeValue[], key: string | null | undefined): string {
  if (!key) return '';
  return values.find((v) => v.key === key)?.label ?? key;
}

/** Purposes this case offers: the briefcase's contactPurposes, in code-table order (web purposeOptions). */
export function purposeOptions(codes: FormCodes, c: Pick<BriefcaseCase, 'contactPurposes'>): CodeOption[] {
  const all = codes['contact-purpose'];
  const offered = c.contactPurposes;
  return offered.length ? all.filter((o) => offered.includes(o.key)) : [...all];
}

/** The web form's "source" (contact-source code): cps on a CPS case, service-case on a service case. */
export function sourceOf(kind: CaseKind): string {
  return kind === 'cps' ? 'cps' : 'service-case';
}

/** Product extras the case page turns on (childSeenAlone on both; inResidence on service cases only). */
export function extrasFor(kind: CaseKind): { childSeenAlone: boolean; inResidence: boolean } {
  return { childSeenAlone: true, inResidence: kind === 'service' };
}

export interface PersonOption {
  readonly personId: string;
  readonly name: string;
  /** Role labels joined with commas, as the web shows them ("· Role: Parent, Initial contact caregiver"). */
  readonly roles: string;
}

/** MOB-VIS-06: participants and subjects are picked from the case's people only. */
export function personOptions(c: Pick<BriefcaseCase, 'people'>, roles: readonly CodeValue[]): PersonOption[] {
  return c.people.map((p) => ({
    personId: p.personId,
    name: personName(p.person),
    roles: p.roles.map((r) => labelOf(roles, r)).join(', '),
  }));
}

export function toggle(list: readonly string[], key: string, on: boolean): string[] {
  const has = list.includes(key);
  if (on && !has) return [...list, key];
  if (!on && has) return list.filter((k) => k !== key);
  return [...list];
}

/**
 * A new visit's starting values, as the web form starts a new note (contact-note-form.component.ts
 * draftOf): purpose CPS ticked on a CPS case when the case offers it; "initiated"; the child-seen-alone
 * and in-residence boxes unticked. The visit times stay empty until the worker presses Start
 * (MOB-VIS-04).
 */
export function newVisitPreset(kind: CaseKind, c: Pick<BriefcaseCase, 'contactPurposes'>): Partial<ContactDraft> {
  const cpsOffered = kind === 'cps' && (c.contactPurposes.length === 0 || c.contactPurposes.includes('cps'));
  return {
    purposes: cpsOffered ? ['cps'] : [],
    direction: 'initiated',
    childSeenAlone: false,
    inResidence: kind === 'service' ? false : null,
  };
}

// ----- other persons (CJAMS "+ Other Person"; MOB-VIS-06) -------------------------------------------

export const MAX_OTHER_PERSONS = 20;
export const OTHER_NAME_MAX = 200;
export const OTHER_ROLE_MAX = 100;

export function addOther(d: ContactDraft): ContactDraft {
  if (d.otherPersons.length >= MAX_OTHER_PERSONS) return d;
  return { ...d, otherPersons: [...d.otherPersons, { name: '', role: '' }] };
}

export function updateOther(d: ContactDraft, i: number, patch: { name?: string; role?: string }): ContactDraft {
  return {
    ...d,
    otherPersons: d.otherPersons.map((o, n) =>
      n === i
        ? {
            name: (patch.name ?? o.name).slice(0, OTHER_NAME_MAX),
            role: (patch.role ?? o.role ?? '').slice(0, OTHER_ROLE_MAX),
          }
        : o,
    ),
  };
}

export function removeOther(d: ContactDraft, i: number): ContactDraft {
  return { ...d, otherPersons: d.otherPersons.filter((_, n) => n !== i) };
}

/**
 * The draft as it is submitted: other persons left without a name are dropped and the rest trimmed,
 * as the web form's body() does.
 */
export function forSubmit(d: ContactDraft): ContactDraft {
  return {
    ...d,
    otherPersons: d.otherPersons
      .filter((o) => o.name.trim())
      .map((o) => ({ name: o.name.trim(), ...(o.role?.trim() ? { role: o.role.trim() } : {}) })),
  };
}

// ----- times (MOB-VIS-04) ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');

/** "12/03/2026" in the agency's zone. */
export function dateText(iso: string | null, tz: string): string {
  if (!iso) return '';
  const p = zonedParts(Date.parse(iso), tz);
  return `${pad(p.month)}/${pad(p.day)}/${p.year}`;
}

/** "2:05 PM" in the agency's zone. */
export function timeText(iso: string | null, tz: string): string {
  if (!iso) return '';
  const p = zonedParts(Date.parse(iso), tz);
  const h = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h}:${pad(p.minute)} ${p.hour < 12 ? 'AM' : 'PM'}`;
}

export interface WallDate {
  year: number;
  month: number;
  day: number;
}
export interface WallTime {
  hour: number;
  minute: number;
}

/** Accepts 12/03/2026, 12/3/2026 and 2026-12-03. */
export function parseDate(text: string): WallDate | null {
  const t = text.trim();
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  let year: number, month: number, day: number;
  if (m) {
    month = Number(m[1]);
    day = Number(m[2]);
    year = Number(m[3]);
  } else {
    m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (!m) return null;
    year = Number(m[1]);
    month = Number(m[2]);
    day = Number(m[3]);
  }
  if (month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return { year, month, day };
}

/** Accepts 2:05 PM, 2:05pm, 14:05 and 9:30 a.m. */
export function parseTime(text: string): WallTime | null {
  const m = /^(\d{1,2}):(\d{2})\s*([ap])?\.?\s*(m\.?)?$/i.exec(text.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  if (minute > 59) return null;
  const half = m[3]?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return null;
    if (half === 'a' && hour === 12) hour = 0;
    else if (half === 'p' && hour !== 12) hour += 12;
  } else if (hour > 23) return null;
  return { hour, minute };
}

/** The instant for a date and time typed in the agency's zone, as an ISO string with the zone's offset. */
export function zonedIso(date: WallDate, time: WallTime, tz: string): string {
  return toZonedIso(fromZonedWallClock({ ...date, ...time }, tz), tz);
}

export function wallDateOf(iso: string, tz: string): WallDate {
  const p = zonedParts(Date.parse(iso), tz);
  return { year: p.year, month: p.month, day: p.day };
}

// ----- travel duration (CJAMS Travel Duration HH / MM) ------------------------------------------------

export function travelParts(minutes: number | null): { hours: string; minutes: string } {
  if (minutes === null) return { hours: '', minutes: '' };
  return { hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60) };
}

/** Hours 0–24 and minutes 0–59, as the web inputs allow; both empty means no travel time. */
export function travelMinutesOf(hours: string, minutes: string): { ok: true; value: number | null } | { ok: false } {
  const h = hours.trim();
  const m = minutes.trim();
  if (!h && !m) return { ok: true, value: null };
  const num = (s: string) => (s === '' ? 0 : /^\d+$/.test(s) ? Number(s) : NaN);
  const hh = num(h);
  const mm = num(m);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh > 24 || mm > 59) return { ok: false };
  const total = hh * 60 + mm;
  return total > 1440 ? { ok: false } : { ok: true, value: total };
}

// ----- required fields -------------------------------------------------------------------------------

/** The required fields left empty, by the form's names (date and start always; then the agency's). */
export function missingFields(d: ContactDraft, required: readonly string[]): string[] {
  const out: string[] = [];
  if (!d.occurredAt) out.push('date', 'start');
  const byField: Record<string, string> = {
    purposes: 'purposes',
    type: 'type',
    locationCode: 'location',
    endedAt: 'end-time',
    participantPersonIds: 'participants',
    direction: 'direction',
    completed: 'outcome',
    subjectPersonIds: 'subjects',
    notes: 'notes',
  };
  for (const e of missingRequired(d, required)) out.push(byField[e.field ?? ''] ?? e.field ?? '');
  return out;
}

export function isRequired(field: string, required: readonly string[]): boolean {
  return field === 'date' || field === 'start' || required.includes(field);
}

/** True when the draft has nothing the worker entered beyond the preset (used to name an empty draft). */
export function isBlank(d: ContactDraft): boolean {
  return (
    !d.type &&
    !d.occurredAt &&
    !d.endedAt &&
    !d.locationCode &&
    !d.location.trim() &&
    d.participantPersonIds.length === 0 &&
    d.subjectPersonIds.length === 0 &&
    d.otherPersons.length === 0 &&
    d.travelMinutes === null &&
    draftNarrative(d).length === 0
  );
}

