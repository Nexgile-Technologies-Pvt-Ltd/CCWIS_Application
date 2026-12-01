import type { AgeGroup, PersonProfile, ProfileRules } from '../../core/api/person-types';

/** CJAMS worker-safety questions (worker-safety-question), in CJAMS order (video 1 f0014). */
export const SAFETY_QUESTIONS: [key: string, label: string][] = [
  ['danger-to-self', 'Danger to self?'],
  ['mentally-impaired', 'Appearance of mentally impaired?'],
  ['danger-to-worker', 'Danger to worker?'],
  ['mental-illness-signs', 'Signs of mental illness?'],
];

/** Coded physical description fields and their code tables (video 1 f0012, left column). */
export const PHYSICAL_SELECTS: [key: string, label: string, table: string][] = [
  ['glassesWorn', 'Glasses', 'glasses'],
  ['hairColor', 'Hair colour', 'hair-color'],
  ['hairTexture', 'Hair texture', 'hair-texture'],
  ['eyeColor', 'Eye colour', 'eye-color'],
  ['skinTone', 'Skin tone', 'skin-tone'],
  ['physicalBuild', 'Physical build', 'physical-build'],
];
const PHYSICAL_NUMBERS = ['heightFeet', 'heightInches', 'weightPounds', 'weightOunces'];
/** Free-text physical description recorded before increment 149, shown read-only. */
export const EARLIER_PHYSICAL: [key: string, label: string][] = [
  ['height', 'Height'],
  ['weight', 'Weight'],
  ['hair', 'Hair'],
  ['eyes', 'Eyes'],
  ['skin', 'Skin'],
  ['build', 'Build'],
  ['glasses', 'Glasses'],
];

export const PROFILE_FORM_TABLES = [
  'sex',
  'race',
  'ethnicity',
  'language',
  'prior-permanency',
  'yes-no-unknown',
  'mother-married-at-birth',
  'marital-status',
  'name-prefix',
  'name-suffix',
  'country',
  'nationality',
  'sen-substance-class',
  'person-living-arrangement',
  ...PHYSICAL_SELECTS.map((p) => p[2]),
];

export type Draft = Record<string, string | boolean>;
export interface ProfileDraft {
  values: Draft;
  races: Record<string, boolean>;
  physical: Record<string, string>;
  safety: Record<string, { answer: string; reason: string }>;
}

const TEXT_FIELDS = [
  'givenName',
  'middleName',
  'familyName',
  'namePrefix',
  'nameSuffix',
  'birthDate',
  'deathDate',
  'sex',
  'ethnicity',
  'primaryLanguage',
  'secondaryLanguage',
  'tribalAffiliation',
  'priorAdoption',
  'priorAdoptionOn',
  'priorGuardianship',
  'priorGuardianshipOn',
  'motherMarried',
  'icwaInquiry',
  'icwaUnderDefinition',
  // Increment 179 (CJAMS Person Module r43–r47).
  'icwaMembership',
  'icwaTribeName',
  'icwaLegalNotice',
  'icwaNotifiedOn',
  'usCitizen',
  'citizenship',
  'secondaryCitizenship',
  'nationality',
  'religion',
  'occupation',
  'maritalStatus',
  'maritalComment',
  'senSubstanceClass',
  // Increment 214 (C-2.1).
  'livingArrangement',
  'livingArrangementDescription',
] as const;
const FLAGS = [
  'birthDateEstimated',
  'deathDateEstimated',
  'interpreterNeeded',
  'priorAdoptionIntercountry',
  'sexOffenderChecked',
  'judiciaryCaseSearch',
  'safeHavenBaby',
  'birthMatch',
  'substanceExposedNewborn',
] as const;

/** The form's starting values: the stored profile, or (adding at intake) the search criteria. */
export function draftOf(
  p: PersonProfile | null,
  prefill: { givenName: string; familyName: string; birthDate?: string | null; sex?: string | null } | null,
): ProfileDraft {
  const src = (p ?? {}) as unknown as Record<string, unknown>;
  const values: Draft = {};
  for (const k of TEXT_FIELDS) values[k] = typeof src[k] === 'string' ? (src[k] as string) : '';
  for (const k of FLAGS) values[k] = src[k] === true;
  if (!p && prefill) {
    values['givenName'] = prefill.givenName;
    values['familyName'] = prefill.familyName;
    values['birthDate'] = prefill.birthDate ?? '';
    values['sex'] = prefill.sex ?? '';
    // CJAMS: Primary Language starts as English (video 1 f0226).
    values['primaryLanguage'] = 'english';
  }
  // Increment 214 (C-2.1): Primary language defaults to English on a profile that has none recorded.
  if (p && !values['primaryLanguage']) values['primaryLanguage'] = 'english';
  const ph = (p?.physical ?? {}) as Record<string, unknown>;
  const physical = Object.fromEntries(
    [...PHYSICAL_NUMBERS, ...PHYSICAL_SELECTS.map((s) => s[0]), 'tattoo', 'marks'].map((k) => [
      k,
      ph[k] === null || ph[k] === undefined ? '' : String(ph[k]),
    ]),
  );
  const items = p?.sections['safety']?.items ?? [];
  const safety = Object.fromEntries(
    SAFETY_QUESTIONS.map(([q]) => {
      const open = items.find((i) => i['question'] === q && !i['toOn']);
      return [q, { answer: String(open?.['answer'] ?? ''), reason: String(open?.['reason'] ?? '') }];
    }),
  );
  return { values, races: Object.fromEntries((p?.races ?? []).map((r) => [r, true])), physical, safety };
}

/** The request body for PUT /persons/:id/profile (or `profile` on POST /persons). */
export function bodyOf(d: ProfileDraft): Record<string, unknown> {
  const text = (k: string) => {
    const v = d.values[k];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };
  const body: Record<string, unknown> = {};
  for (const k of TEXT_FIELDS) body[k] = text(k);
  for (const k of FLAGS) body[k] = d.values[k] === true;
  body['givenName'] = text('givenName') ?? '';
  body['familyName'] = text('familyName') ?? '';
  body['priorAdoptionIntercountry'] =
    d.values['priorAdoption'] === 'yes' ? d.values['priorAdoptionIntercountry'] === true : null;
  body['races'] = Object.keys(d.races).filter((r) => d.races[r]);
  const physical: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(d.physical)) {
    const value = v.trim();
    physical[k] = !value ? null : PHYSICAL_NUMBERS.includes(k) ? Math.round(Number(value)) : value;
  }
  body['physical'] = physical;
  body['workerSafety'] = Object.fromEntries(
    Object.entries(d.safety).map(([q, a]) => [
      q,
      { answer: a.answer || null, reason: a.reason.trim() || null },
    ]),
  );
  return body;
}

/** CJAMS "Age: N Years N month(s) N Day(s)" (video 1 f0012). */
export function ageDetail(birthDate: string, today: Date): string {
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  let years = today.getFullYear() - y;
  let months = today.getMonth() + 1 - m;
  let days = today.getDate() - d;
  if (days < 0) {
    months -= 1;
    days += new Date(today.getFullYear(), today.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return years < 0 ? '' : `${years} years ${months} month(s) ${days} day(s)`;
}

export function ageGroupOf(birthDate: string, rules: ProfileRules | null, today: Date): AgeGroup {
  if (!birthDate || !rules) return 'unknown';
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  const months = (today.getFullYear() - y) * 12 + (today.getMonth() + 1 - m) - (today.getDate() < d ? 1 : 0);
  if (months < rules.thresholds.infantUnderMonths) return 'infant';
  return months < rules.thresholds.adultFromYears * 12 ? 'child' : 'adult';
}
