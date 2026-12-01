import type { Type } from '@angular/core';
import type { WidgetAlert } from '@ccwis/design/angular';
import { type IconName, type SectionMarks, type SectionMenuGroup } from '@ccwis/design/menu';
import type { PersonProfile, ProfileRules } from '../../core/api/person-types';
import { hospitalizationCount } from './health/hospitalization-rows';
import { examsPastDue, missingConsent } from './health/health-defs';
import { profileMarks } from './profile-complete';

/** The person profile's menu groups, in order (product owner, D "person profile", 2026-11-04). */
export const PROFILE_GROUPS = [
  'Identity',
  'Contact and address',
  'Health',
  'Education and work',
  'Finance',
  'Transition',
] as const;
export type ProfileGroup = (typeof PROFILE_GROUPS)[number];

/** What decides whether a section shows: the loaded person and the viewer's permissions. */
export interface ProfileMenuContext {
  readonly person: PersonProfile | null;
  readonly can: (permission: string, level: 'read' | 'use') => boolean;
}

/** An event a section adds to the right rail's timeline (from data the profile already holds). */
export interface ProfileTimelineEvent {
  readonly at: string;
  readonly title: string;
  readonly detail: string;
  readonly icon: string;
  readonly tone: 'info' | 'warning' | 'neutral' | 'error' | 'success';
}

/**
 * One section of the person profile (increment 214). Later increments (215–219: contact, health,
 * education, finance, transition) add a section by adding ONE entry to `PROFILE_SECTIONS` and their
 * own component; the shell (`person-profile.component.*`) is not changed.
 *
 * - `load` imports the section's standalone component lazily. The component reads the person, the
 *   edit right and the change callback from `PROFILE_SECTION` (profile-context.ts); `inputs` are
 *   passed to it as component inputs (e.g. which profile sections or records it lists).
 * - `shown` hides a section for this person or viewer (age, permission).
 * - `marks` are the menu's status marks, from real data only (with `person.profile-rules` once loaded).
 * - `alerts` and `timeline` feed the right rail (health alerts come this way in 216–218).
 */
export interface ProfileSectionEntry {
  readonly id: string;
  readonly label: string;
  readonly group: ProfileGroup;
  readonly icon: IconName;
  readonly load: () => Promise<Type<unknown>>;
  readonly inputs?: Readonly<Record<string, unknown>>;
  readonly shown?: (c: ProfileMenuContext) => boolean;
  readonly marks?: (p: PersonProfile, rules: ProfileRules | null) => SectionMarks | undefined;
  readonly alerts?: (p: PersonProfile) => readonly WidgetAlert[];
  readonly timeline?: (p: PersonProfile) => readonly ProfileTimelineEvent[];
}

/** A count over profile sections the server returned; a section it left out (not permitted) has no mark. */
export function countMark(
  p: PersonProfile,
  keys: readonly string[],
  countOf: readonly [string, string],
): SectionMarks | undefined {
  const shown = keys
    .map((k) => p.sections[k])
    .filter((s): s is NonNullable<typeof s> => s !== undefined && !s.restricted);
  if (!shown.length) return undefined;
  return { count: shown.reduce((n, s) => n + s.items.length, 0), countOf };
}

const sections = () => import('./profile-tabs').then((m) => m.ProfileSectionsTabComponent);
const records = () => import('./profile-tabs').then((m) => m.ProfileRecordsTabComponent);

/**
 * The registry: the person profile's sections in menu order within each group. Accessible names
 * (labels) are unchanged from before 214, as the live walks use them.
 */
export const PROFILE_SECTIONS: readonly ProfileSectionEntry[] = [
  // Identity
  {
    id: 'overview',
    label: 'Profile',
    group: 'Identity',
    icon: 'account_box',
    load: () => import('./profile-identity.component').then((m) => m.ProfileIdentityComponent),
    // CW-ASMT-002 (client): a tick once the profile's required questions are answered and saved.
    marks: (p, rules) => profileMarks(p, rules),
  },
  {
    id: 'relationships',
    label: 'Relationships',
    group: 'Identity',
    icon: 'groups',
    load: () => import('./profile-tabs').then((m) => m.ProfileRelationshipsComponent),
    marks: (p) => ({ count: p.relationships.length, countOf: ['relationship', 'relationships'] }),
  },
  {
    id: 'merges',
    label: 'Duplicates and merges',
    group: 'Identity',
    icon: 'content_copy',
    load: () => import('./profile-tabs').then((m) => m.ProfileMergesComponent),
  },
  // Contact and address
  {
    id: 'address',
    label: 'Address',
    group: 'Contact and address',
    icon: 'location_on',
    load: sections,
    inputs: { keys: ['addresses'] },
    marks: (p) => countMark(p, ['addresses'], ['address', 'addresses']),
  },
  {
    id: 'living-arrangement',
    label: 'Living arrangement',
    group: 'Contact and address',
    icon: 'bedding',
    load: records,
    inputs: { kinds: [['living-arrangement', 'Living arrangement']] },
  },
  {
    id: 'contact',
    label: 'Contact info',
    group: 'Contact and address',
    icon: 'contact_page',
    load: sections,
    inputs: { keys: ['phones', 'emails'] },
    marks: (p) => countMark(p, ['phones', 'emails'], ['phone or email', 'phones and emails']),
  },
  // Health: video 10 validation (increments 216–218) — the sub-menu of B9 inside the Health tab
  // (health/health-tab.component.ts), from Person Health Summary to Health Passport.
  {
    id: 'health',
    label: 'Health',
    group: 'Health',
    icon: 'medical_services',
    load: () => import('./health/health-tab.component').then((m) => m.HealthTabComponent),
    marks: (p) => countMark(p, ['health'], ['health record', 'health records']),
    alerts: (p) => healthAlerts(p),
    timeline: (p) => healthEvents(p),
  },
  // Increment 230 (OOH-D-46, Q-9): the Hospitalization sub-section, ahead of the rest of 216.
  {
    id: 'hospitalization',
    label: 'Hospitalization',
    group: 'Health',
    icon: 'local_hospital',
    load: () =>
      import('./health/hospitalization-section.component').then((m) => m.HospitalizationSectionComponent),
    marks: (p) => {
      const n = hospitalizationCount(p);
      return n === null ? undefined : { count: n, countOf: ['hospitalization', 'hospitalizations'] };
    },
  },
  // Education and work
  {
    id: 'education',
    label: 'Education',
    group: 'Education and work',
    icon: 'backpack',
    load: () => import('./profile-tabs').then((m) => m.ProfileEducationComponent),
  },
  {
    id: 'employment',
    label: 'Employment',
    group: 'Education and work',
    icon: 'work',
    load: records,
    inputs: { kinds: [['employment', 'Employment']] },
  },
  // Increment 248 (B3): "18-21" between Employment and Military, as the reference order lists it.
  {
    id: 'extended',
    label: '18-21',
    group: 'Education and work',
    icon: 'update',
    load: () => import('./profile-tabs').then((m) => m.ProfileExtendedCareComponent),
    // Increment 97 (CJAMS 18-21): only for youth in the configured ages.
    shown: (c) => !!c.person?.extendedCare,
  },
  {
    id: 'military',
    label: 'Military',
    group: 'Education and work',
    icon: 'military_tech',
    load: records,
    inputs: { kinds: [['military', 'Military']] },
  },
  // Finance
  {
    id: 'finance',
    label: 'Finance',
    group: 'Finance',
    icon: 'attach_money',
    load: sections,
    inputs: { keys: ['income'] },
    marks: (p) => countMark(p, ['income'], ['income record', 'income records']),
  },
  // Transition
  {
    id: 'life-skills',
    label: 'Life skills',
    group: 'Transition',
    icon: 'lightbulb',
    load: records,
    inputs: { kinds: [['life-skills', 'Life skills']] },
  },
  {
    id: 'nytd',
    label: 'NYTD',
    group: 'Transition',
    icon: 'school',
    load: records,
    // Increment 159: independent living services (45 CFR 1356.81(a)) beside the NYTD survey.
    inputs: {
      kinds: [
        ['nytd', 'NYTD'],
        ['nytd-service', 'Independent living services'],
      ],
    },
  },
  {
    id: 'foster-care',
    label: 'Foster care history',
    group: 'Transition',
    icon: 'hotel',
    load: () => import('./profile-tabs').then((m) => m.ProfileFosterCareComponent),
    // Increment 188 (IVE-FC-8): removals with their IV-E episodes; shown to IV-E staff.
    shown: (c) => c.can('eligibility.ive.read', 'read'),
  },
];

/** The sections this person and viewer get, in registry order. */
export function shownSections(
  entries: readonly ProfileSectionEntry[],
  c: ProfileMenuContext,
): ProfileSectionEntry[] {
  return entries.filter((e) => !e.shown || e.shown(c));
}

/** The grouped section menu with icons and marks; empty groups are left out. */
export function profileMenu(
  entries: readonly ProfileSectionEntry[],
  p: PersonProfile | null,
  rules: ProfileRules | null = null,
): SectionMenuGroup[] {
  return PROFILE_GROUPS.map((label) => ({
    label,
    items: entries
      .filter((e) => e.group === label)
      .map((e) => {
        const marks = p && e.marks ? e.marks(p, rules) : undefined;
        return { id: e.id, label: e.label, icon: e.icon, ...(marks ? { marks } : {}) };
      }),
  })).filter((g) => g.items.length > 0);
}

/** Alerts the sections add to the rail (most severe first is the rail's job). */
export function sectionAlerts(entries: readonly ProfileSectionEntry[], p: PersonProfile): WidgetAlert[] {
  return entries.flatMap((e) => (e.alerts ? [...e.alerts(p)] : []));
}

/** Timeline events the sections add to the rail. */
export function sectionEvents(
  entries: readonly ProfileSectionEntry[],
  p: PersonProfile,
): ProfileTimelineEvent[] {
  return entries.flatMap((e) => (e.timeline ? [...e.timeline(p)] : []));
}

/**
 * Video 10 validation (C-2.5, D "alerts: overdue exams, missing consent"): a psychotropic medication
 * without its consent upload, and exams whose next appointment date has passed (real data only).
 */
export function healthAlerts(
  p: PersonProfile,
  today = new Intl.DateTimeFormat('en-CA').format(Date.now()),
): WidgetAlert[] {
  const health = p.sections['health'];
  if (!health || health.restricted) return [];
  const out: WidgetAlert[] = [];
  const consent = missingConsent(health);
  if (consent)
    out.push({
      key: 'health-consent',
      tone: 'error',
      title: 'Psychotropic consent missing',
      detail: `${consent} psychotropic medication${consent === 1 ? '' : 's'} without the uploaded consent`,
      icon: 'local_pharmacy',
    });
  const late = examsPastDue(health, today).length;
  if (late)
    out.push({
      key: 'health-exams',
      tone: 'warning',
      title: 'Exam overdue',
      detail: `${late} exam${late === 1 ? '' : 's'} past the next appointment date`,
      icon: 'medical_services',
    });
  return out;
}

/** Hospitalisations and exams from the health records (shown only to viewers who may see health). */
export function healthEvents(p: PersonProfile): ProfileTimelineEvent[] {
  const health = p.sections['health'];
  if (!health || health.restricted) return [];
  return health.items.flatMap((i): ProfileTimelineEvent[] => {
    const at = typeof i['fromOn'] === 'string' ? i['fromOn'] : null;
    if (!at) return [];
    if (i['type'] === 'hospitalization')
      return [
        {
          at,
          title: 'Hospitalization',
          detail: String(i['description'] ?? ''),
          icon: 'local_hospital',
          tone: 'warning',
        },
      ];
    if (i['type'] === 'assessment')
      return [
        {
          at,
          title: 'Health exam',
          detail: String(i['description'] ?? ''),
          icon: 'medical_services',
          tone: 'info',
        },
      ];
    return [];
  });
}
