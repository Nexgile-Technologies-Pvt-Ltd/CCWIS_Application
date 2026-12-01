import type { WidgetAlert } from '@ccwis/design/angular';
import type { PersonProfile, ProfileRules } from '../../core/api/person-types';
import { ageGroupOf } from './profile-draft';
import { type ProfileSectionEntry, sectionAlerts } from './profile-menu';

/** C-2.1's required identity answers, in the form's order (date of birth, gender, race, ethnicity). */
const REQUIRED_IDENTITY: readonly [field: string, label: string][] = [
  ['birthDate', 'Date of birth'],
  ['sex', 'Gender'],
  ['races', 'Race'],
  ['ethnicity', 'Ethnicity'],
];

/**
 * Increment 214: the required identity answers this person's profile lacks, by the agency's
 * `person.profile-rules` for the person's age group when a profile is changed. Without the rules
 * (still loading) every one of them counts as required, as the API's defaults do.
 */
export function missingIdentity(p: PersonProfile, rules: ProfileRules | null, today: Date): string[] {
  const group = ageGroupOf(p.birthDate ?? '', rules, today);
  const required = (field: string) => rules?.rules.update[group][field]?.required ?? true;
  const empty = (field: string) => {
    const v = (p as unknown as Record<string, unknown>)[field];
    return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
  };
  return REQUIRED_IDENTITY.filter(([f]) => required(f) && empty(f)).map(([, label]) => label);
}

/**
 * The right rail's alerts, from real data only: read-only states, the missing required identity
 * answers, the person's flags, then what the registered sections add (health, later). Errors
 * first, then warnings, then notes (the rail shows the most severe first).
 */
export function profileAlerts(
  p: PersonProfile,
  rules: ProfileRules | null,
  today: Date,
  entries: readonly ProfileSectionEntry[],
  languageLabel: (code: string) => string,
): WidgetAlert[] {
  const missing = missingIdentity(p, rules, today);
  const alerts: WidgetAlert[] = [
    ...(p.sealed
      ? [{ key: 'sealed', tone: 'warning' as const, title: 'Read-only: sealed', icon: 'lock' }]
      : []),
    ...(p.mergedIntoId
      ? [
          {
            key: 'merged',
            tone: 'warning' as const,
            title: 'Read-only: merged',
            detail: 'Work on the surviving record',
          },
        ]
      : []),
    ...(missing.length && !p.sealed && !p.mergedIntoId
      ? [
          {
            key: 'missing-identity',
            tone: 'warning' as const,
            title: 'Required profile answers missing',
            detail: missing.join(', '),
            icon: 'warning',
          },
        ]
      : []),
    ...(p.deathDate ? [{ key: 'died', tone: 'neutral' as const, title: 'Date of death recorded' }] : []),
    ...(p.senStatus?.status === 'active'
      ? [{ key: 'sen', tone: 'warning' as const, title: 'Substance-exposed newborn', detail: 'Active' }]
      : []),
    ...(p.interpreterNeeded
      ? [
          {
            key: 'interpreter',
            tone: 'info' as const,
            title: 'Interpreter needed',
            detail: p.primaryLanguage ? languageLabel(p.primaryLanguage) : '',
          },
        ]
      : []),
    ...(p.extendedCare?.anyMet
      ? [{ key: 'xc', tone: 'info' as const, title: 'Meets an extended foster care condition' }]
      : []),
    ...sectionAlerts(entries, p),
  ];
  const rank = { error: 0, warning: 1, info: 2, success: 3, neutral: 3 } as const;
  return alerts
    .map((a, i) => ({ a, i }))
    .sort((x, y) => rank[x.a.tone] - rank[y.a.tone] || x.i - y.i)
    .map((x) => x.a);
}
