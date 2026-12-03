import type { CaseKind, CasePerson } from '@/core/api/types';
import { ageOn, formatDate, formatDateTime, relative } from '@/core/util/time';

/** Display helpers shared by the shell's screens. */

export const caseTypeLabel = (kind: CaseKind) => (kind === 'cps' ? 'CPS investigation' : 'Service case');

export function personName(p: CasePerson): string {
  return p.person ? `${p.person.givenName} ${p.person.familyName}` : 'Unknown person';
}

export function birthAndAge(birthDate: string | null | undefined, now: number, tz: string): string | null {
  if (!birthDate) return null;
  const age = ageOn(birthDate.slice(0, 10), now, tz);
  const dob = formatDate(Date.parse(`${birthDate.slice(0, 10)}T12:00:00Z`), 'UTC');
  return age === null ? `Born ${dob}` : `Born ${dob} (age ${age})`;
}

/** "in 3 h" / "2 d ago" with the exact time for screen readers and the second line. */
export function dueText(dueAt: string, now: number, tz: string): { short: string; exact: string } {
  return { short: relative(Date.parse(dueAt), now), exact: formatDateTime(Date.parse(dueAt), tz) };
}

export function agoText(iso: string | null | undefined, now: number): string {
  if (!iso) return 'never';
  return relative(Date.parse(iso), now);
}

export function dateText(iso: string | null | undefined, tz: string): string {
  return iso ? formatDate(Date.parse(iso), tz) : 'Not recorded';
}

export function dateTimeText(iso: string | null | undefined, tz: string): string {
  return iso ? formatDateTime(Date.parse(iso), tz) : 'Not recorded';
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
