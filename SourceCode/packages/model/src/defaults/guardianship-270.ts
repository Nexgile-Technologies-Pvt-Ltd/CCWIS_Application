import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';

const yesNo = (key: string, label: string, readOnly = false): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
  width: 'full',
  ...(readOnly ? { readOnly: true } : {}),
});
/** The three Yes/No/NA questions: not required, starting at NA (GAP2-9). */
const yesNoNa = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no-na',
  default: 'na',
  width: 'full',
});

/**
 * Increment 270 (GAP2-8, GAP2-9): items 1-5 of the guardianship disclosure checklist are set by the
 * system from the records (six months with the provider, the provider approved for guardianship
 * assistance, under 18, reunification and adoption not the approved goals) and shown read-only.
 */
export const GAP_DISCLOSURE_DERIVED = [
  'committedSixMonths',
  'providerApproved',
  'under18',
  'reunificationRuledOut',
  'adoptionRuledOut',
] as const;

/**
 * Increment 270 (GAP2-8, GAP2-9): the sixteen Yes/No items of the disclosure checklist in the video's
 * words, with generic names ("the agency", "the local office"). Item 16 (suspension and termination)
 * is its own item; version 1 merged it into item 15.
 */
const GAP_DISCLOSURE_ITEMS: readonly (readonly [string, string])[] = [
  [
    'committedSixMonths',
    'The child has been committed to the agency and placed with the provider for at least six (6) months.',
  ],
  ['providerApproved', 'The provider is approved for the Guardianship Assistance Program.'],
  [
    'under18',
    'The child must be under 18 years of age at the time of the court hearing awarding custody and guardianship.',
  ],
  ['reunificationRuledOut', 'Reunification has been ruled out as a permanency plan.'],
  ['adoptionRuledOut', 'Adoption has been ruled out as a permanency plan.'],
  [
    'safeHome',
    'The caregiver is able to provide a safe and stable home that promotes health, well-being and permanency for the child.',
  ],
  [
    'independentSupport',
    'The caregiver has an independent means of financial support for themselves and their family other than the Guardianship Assistance Program.',
  ],
  [
    'orientation',
    'The caregiver attended an orientation meeting or received an overview from the caseworker.',
  ],
  [
    'requirementsDiscussed',
    'The caregiver and the caseworker have discussed the requirements and expectations for participating in the Guardianship Assistance Program.',
  ],
  ['agreesToParticipate', 'The caregiver agrees to participate in the Guardianship Assistance Program.'],
  [
    'agreementBeforeAward',
    'The caregiver entered an agreement prior to the award of custody and guardianship by the court in order to receive the assistance payment.',
  ],
  ['mentalHealth', 'The caregiver is willing to complete authorization of mental health history.'],
  [
    'aftercare',
    "The caregiver understands that the caseworker will provide aftercare services and two final visits to the home within sixty (60) days of guardianship being awarded. The caregiver understands that visits should take place in the caregiver's home and include all family members.",
  ],
  [
    'servicesClosed',
    'The caregiver understands that the out-of-home services will be closed after the rescission of court commitment and the award of guardianship unless the caseworker and the family agree that additional services are needed.',
  ],
  [
    'reconsideration',
    "The caregiver must complete annual reconsideration to continue the assistance. The caregiver must notify the local office of the agency and the court if there are any changes in the child's living arrangements.",
  ],
  [
    'suspensionRule',
    'The caregiver understands that the assistance will immediately be suspended if the child is no longer living with the guardian. The assistance will be terminated if the child is not returned to the custody of the guardian within sixty (60) days.',
  ],
];

const DERIVED = new Set<string>(GAP_DISCLOSURE_DERIVED);

export const GAP_DISCLOSURE: FormDefinition = {
  key: 'casework.gap-disclosure',
  // v2 (increment 270, GAP2-8, GAP2-9): the video's sixteen items and three Yes/No/NA questions;
  // the disclosure date is the day of the first save and items 1-5 come from the records.
  version: 2,
  sections: [
    {
      key: 'disclosure',
      label: 'Disclosure',
      fields: [
        { key: 'disclosureOn', label: 'Disclosure date', type: 'date', readOnly: true },
        { key: 'planningMeetingOn', label: 'Date of planning meeting', type: 'date', required: true },
        {
          key: 'successorGuardian',
          label: 'Enter name of the successor guardian',
          type: 'text',
          maxLength: 200,
        },
      ],
    },
    {
      key: 'checklist',
      label: 'Checklist',
      fields: GAP_DISCLOSURE_ITEMS.flatMap(([k, l], i): FieldDefinition[] => {
        const item = yesNo(k, `${i + 1}. ${l}`, DERIVED.has(k));
        // GAP2-9: answering Yes to "attended an orientation meeting" asks for its date.
        return k === 'orientation'
          ? [
              item,
              {
                key: 'orientationOn',
                label: 'Orientation meeting date',
                type: 'date',
                required: true,
                indent: true,
                visibleWhen: { field: 'orientation', equals: 'yes' },
              },
            ]
          : [item];
      }),
    },
    {
      key: 'child',
      label: 'About the child',
      fields: [
        yesNoNa(
          'consultation14',
          'If the child is 14 years of age or older, has an age-appropriate consultation taken place with the child regarding the guardianship arrangement?',
        ),
        yesNoNa('attachedPrimary', 'Does the child demonstrate a strong attachment to the primary guardian?'),
        yesNoNa(
          'attachedSecondary',
          'Does the child demonstrate a strong attachment to the secondary guardian?',
        ),
      ],
    },
  ],
};

/** The items of the disclosure checklist that must be Yes before it goes to the supervisor. */
export const GAP_DISCLOSURE_YES = GAP_DISCLOSURE_ITEMS.map(([k]) => k);

/**
 * Increment 270 (GAP2-8 item 2, GAP1-44): the placement structures whose provider is approved for
 * guardianship assistance (`allowed` 1 = yes). A placement saved without a structure falls back to
 * its AFCARS setting (a family foster home). Agencies set their own list.
 */
export const GAP_PLACEMENT_STRUCTURES: DecisionTable = {
  key: 'casework.gap-placement-structures',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['structure', 'setting'],
  outputs: ['allowed'],
  rules: [
    {
      id: 'family-homes',
      when: [{ in: ['relative-foster-care', 'regular-foster-care', 'agency-foster-home'] }, { any: true }],
      then: { allowed: true },
    },
    {
      id: 'no-structure',
      when: [{ eq: '' }, { in: ['foster-family-relative', 'foster-family-non-relative'] }],
      then: { allowed: true },
    },
    { id: 'other', when: [{ any: true }, { any: true }], then: { allowed: false } },
  ],
};

export const GUARDIANSHIP_270_RULES = [GAP_PLACEMENT_STRUCTURES] as const;
