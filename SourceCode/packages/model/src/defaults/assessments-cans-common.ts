import type { FieldCondition, FieldDefinition, RatingAnchor } from '@ccwis/engine-forms';

/**
 * Increment 212 (docs/briefs/instruments/212b.md): what CANS out-of-home and CANS-F share — the
 * rating legends, the rated-row builder (rating, comment required for a rating of 1 or more, CANS-F's
 * "Strength?" box) and the item lists both instruments use. Product owner Q5: the reference videos'
 * wording, kept as data in swappable form definitions (no licence pack).
 */

const scale = (labels: readonly string[], from = 0) => ({
  showValues: true,
  anchors: labels.map((label, i): RatingAnchor => ({ value: from + i, label })),
});

/** CANS needs legend. */
export const NEED_SCALE = scale([
  'No evidence of need',
  'Monitor, collect more evidence',
  'ACT to address need',
  'ACT with immediacy, intensity',
]);
/** CANS strengths legend (strength rows start at 3). */
export const STRENGTH_SCALE = scale([
  'Centerpiece strength',
  'Identified & useful strength',
  'Identified but not yet useful',
  'No strength or not yet identified',
]);
/** Trauma experiences over the lifetime: 0–1. */
export const TRAUMA_SCALE = scale([
  'No evidence of experience',
  'Evidence of experience or suspicion of experience',
]);
/** CANS-F rating scale. */
export const FAMILY_SCALE = scale([
  'No evidence of need',
  'Monitor, collect more info',
  'ACT to address need',
  'ACT immediately, intensity',
]);

/** An item, or an item with indented sub-items (Medical/Physical, Runaway). */
export type Item = string | readonly [string, readonly string[]];

/** A camel-case key from a prefix and a label ("ld", "Social Functioning-Peer" → ldSocialFunctioningPeer). */
export function keyOf(prefix: string, label: string): string {
  const words = label
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  return `${prefix}${words.join('')}`;
}

export type RowKind = 'need' | 'strength' | 'trauma' | 'family' | 'family-na';

interface RowOptions {
  readonly indent?: boolean;
  /** Required only while this holds (a sub-item while its parent is rated 1–3). */
  readonly requiredWhen?: FieldCondition;
  readonly visibleWhen?: FieldCondition;
}

const SCALES: Record<RowKind, FieldDefinition['scale']> = {
  need: NEED_SCALE,
  strength: STRENGTH_SCALE,
  trauma: TRAUMA_SCALE,
  family: FAMILY_SCALE,
  'family-na': FAMILY_SCALE,
};

/**
 * One rated row: CANS-F's "Strength?" box (not for "Strength? = N/A" rows), the rating, and the
 * comment — required for a rating of 1 or more ("Comments Required For Ratings Of ≥1"; trauma 0–1:
 * for a 1). A CANS strength row starts at 3.
 */
export function ratedRow(key: string, label: string, kind: RowKind, o: RowOptions = {}): FieldDefinition[] {
  const shared = {
    ...(o.indent ? { indent: true } : {}),
    ...(o.visibleWhen ? { visibleWhen: o.visibleWhen } : {}),
  };
  const top = kind === 'trauma' ? 1 : 3;
  return [
    ...(kind === 'family'
      ? [{ key: `${key}Strength`, label: `${label}: Strength?`, type: 'checkbox' as const, ...shared }]
      : []),
    {
      key,
      label,
      type: 'rating',
      scale: SCALES[kind],
      ...(o.requiredWhen ? { requiredWhen: o.requiredWhen } : { required: true }),
      ...(kind === 'strength' ? { default: 3 } : {}),
      ...shared,
    },
    {
      key: `${key}Comment`,
      label: `Comments: ${label}`,
      type: 'textarea',
      maxLength: 2000,
      requiredWhen: { field: key, between: [1, top] },
      requiredMessage: `Comments are required for ${label} rated ${top === 1 ? '1' : '1 or more'}`,
      ...shared,
    },
  ];
}

/** The rated rows of a list; a sub-item is indented and required while its parent is rated 1–3. */
export function ratedRows(
  prefix: string,
  items: readonly Item[],
  kind: RowKind,
  o: Pick<RowOptions, 'visibleWhen'> = {},
): FieldDefinition[] {
  return items.flatMap((item) => {
    const [label, subs] = typeof item === 'string' ? [item, []] : item;
    const key = keyOf(prefix, label);
    return [
      ...ratedRow(key, label, kind, o),
      ...subs.flatMap((sub) =>
        ratedRow(keyOf(key, sub), sub, kind, {
          ...o,
          indent: true,
          requiredWhen: { field: key, between: [1, 3] },
        }),
      ),
    ];
  });
}

/** The rating keys of rated rows (the summary sheet's sources). */
export const ratingKeys = (fields: readonly FieldDefinition[]) =>
  fields.filter((f) => f.type === 'rating').map((f) => f.key);

/** A heading with the legend and the comment rule, shown above a block of rated rows. */
export const legend = (key: string, label: string, text: string): FieldDefinition => ({
  key,
  label,
  type: 'guidance',
  text,
});

export const NEEDS_TEXT =
  '0 = no evidence of need; 1 = monitor, collect more evidence; 2 = ACT to address need; ' +
  '3 = ACT with immediacy, intensity. Comments: (Comments Required For Ratings Of ≥1)';
export const STRENGTHS_TEXT =
  '0 = centerpiece strength; 1 = identified & useful strength; 2 = identified but not yet useful; ' +
  '3 = no strength or not yet identified. Comments: (Comments Required For Ratings Of ≥1)';
export const TRAUMA_TEXT =
  '0 = No evidence of experience; 1 = Evidence of experience or suspicion of experience. ' +
  'Comments: (Comments Required For Ratings Of ≥1)';
export const FAMILY_TEXT =
  'Rating Scale: 0 = No evidence of need; 1 = Monitor, collect more info; 2 = ACT to address need; ' +
  '3 = ACT immediately, intensity. Comments required for ratings of >=1.';

/** TRAUMA EXPERIENCES (OVER LIFETIME): CANS step 4, CANS-F caregiver and child. */
export const TRAUMA_EXPERIENCES: readonly Item[] = [
  'Sexual Abuse',
  'Physical Abuse',
  'Emotional Abuse',
  'Neglect',
  'Medical Trauma',
  'Witness to Family Violence',
  'Community Violence',
  'School Violence',
  'Natural/Man-made Disasters',
  'War Affected',
  'Terrorism Affected',
  'Witness/Victim to Criminal Activity',
  'Disruptions in Caregiving/Attachment Losses',
];

/** CHILD RISK BEHAVIOURS: CANS step 2, and CANS-F when Risk Behaviors is rated 2 or more. */
export const CHILD_RISK_BEHAVIOURS: readonly Item[] = [
  'Suicide Risk',
  'Self-injurious Behavior',
  'Reckless Behavior',
  'Danger to Others',
  'Sexual Aggression',
  'Sexually Reactive Behavior',
  [
    'Runaway',
    [
      'Frequency of Running',
      'Consistency of Destination',
      'Safety of Destination',
      'Involvement in Illegal Activities',
      'Likelihood of Return on Own',
      'Involvement of Others',
      'Realistic Expectations',
      'Planning',
    ],
  ],
  'Delinquent Behavior',
  'Fire Setting',
  'Intentional Misbehavior',
  'Bullying',
  'Exploited',
];

/** The 17 caregiver items: CANS current caregiver (step 5) and permanency plan caregivers (step 6). */
export const CAREGIVER_ITEMS: readonly Item[] = [
  'Supervision',
  'Involvement with Care',
  'Knowledge',
  'Organization',
  'Resources',
  'Attachment Difficulties',
  'Accessibility to Child Care Services',
  'Residential Stability',
  'Family Stress',
  'Safety',
  'Physical Health',
  'Mental Health',
  'Substance Use',
  'Developmental',
  'Marital/Partner Conflict',
  'Post traumatic Reactions',
  'Caregiver Criminal Behavior',
];

const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

/** Increment 212: the code tables the CANS forms use (seeded values; the agency configures them). */
export const CANS_CODE_TABLES = [
  list('cans-assessment-type', 'CANS assessment type', [
    ['initial', 'Initial'],
    ['reassessment', 'Re-assessment (every 6 months)'],
  ]),
  list('cans-f-timeframe', 'CANS-F timeframe for completion', [
    ['initial', 'Initial'],
    ['reassessment', 'Reassessment'],
    ['closing', 'Closing'],
  ]),
  // PLACEHOLDER values: the video shows "Low" and "Not Recommended" only (open question, QI rule).
  list('cans-service-intensity', 'Service intensity need level', [
    ['low', 'Low'],
    ['moderate', 'Moderate'],
    ['high', 'High'],
  ]),
  list('cans-qrtp-recommendation', 'QRTP recommendation', [
    ['recommended', 'Recommended'],
    ['not-recommended', 'Not Recommended'],
  ]),
  list('cans-current-past', 'Current or past service', [
    ['current', 'Current'],
    ['past', 'Past'],
  ]),
  list('cans-housing', 'Own or rent', [
    ['own', 'Own'],
    ['rent', 'Rent'],
    ['other', 'Other'],
  ]),
] as const;
