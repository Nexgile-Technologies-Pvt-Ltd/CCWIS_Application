import type { MetaItem, PriorityAlert, WidgetAlert } from '@ccwis/design/angular';
import type { PersonProfile } from '../../core/api/person-types';

/**
 * Increment 255 (look kit rollout, People): the pure parts of the person profile's header card and
 * rail. Everything comes from the loaded profile; a fact whose source the server left out (a
 * section the viewer may not read) is not drawn.
 */

/** A priority alert of the person rail: what needs action, and the section to act on it in. */
export interface ProfilePriorityAlert extends PriorityAlert {
  readonly section: string;
}

/** Alerts that need action, by key, and the profile section where the worker acts on them. */
const ACT_IN: Readonly<Record<string, string>> = {
  'missing-identity': 'overview',
};

/**
 * Splits the profile's alerts (profile-alerts.ts) into the rail's pink priority alerts (each opens
 * its section) and the flags without a place to act (read-only states, interpreter, newborn).
 */
export function splitAlerts(alerts: readonly WidgetAlert[]): {
  priority: ProfilePriorityAlert[];
  flags: WidgetAlert[];
} {
  const priority: ProfilePriorityAlert[] = [];
  const flags: WidgetAlert[] = [];
  for (const a of alerts) {
    const section = ACT_IN[a.key];
    if (section) priority.push({ key: a.key, title: a.title, detail: a.detail ?? '', section });
    else flags.push(a);
  }
  return { priority, flags };
}

/**
 * The county of the person's current address, from the addresses section. `null` when the server
 * left the section out or restricted it (no fact is drawn); "Confidential" for a confidential
 * current address; "Not recorded" when there is no current address with a county.
 */
export function currentCounty(p: PersonProfile, label: (code: string) => string): string | null {
  const s = p.sections['addresses'];
  if (!s || s.restricted) return null;
  const current = s.items.find((i) => i['isCurrent'] === true && !i['toOn']);
  if (current?.['confidential'] === true) return 'Confidential';
  const county = current?.['county'];
  return typeof county === 'string' && county ? label(county) : 'Not recorded';
}

/** The alerts fact: "None", "1 alert", "3 alerts". */
export function alertsFact(count: number): string {
  if (count === 0) return 'None';
  return count === 1 ? '1 alert' : `${count} alerts`;
}

/** The header's fact strip: date of birth and age, gender, Person ID, county and alerts. */
export function headerFacts(
  p: PersonProfile,
  f: {
    readonly personId: string;
    readonly date: (iso: string) => string;
    readonly age: string;
    readonly gender: string;
    readonly county: string | null;
    readonly alerts: number;
  },
): MetaItem[] {
  const born = p.birthDate ? f.date(p.birthDate) + (p.birthDateEstimated ? ' (estimated)' : '') : 'Not known';
  return [
    { label: 'Born', value: f.age ? `${born} · ${f.age}` : born },
    { label: 'Gender', value: f.gender },
    { label: 'Person ID', value: f.personId || '—' },
    ...(f.county === null ? [] : [{ label: 'County', value: f.county }]),
    { label: 'Alerts', value: alertsFact(f.alerts) },
  ];
}
