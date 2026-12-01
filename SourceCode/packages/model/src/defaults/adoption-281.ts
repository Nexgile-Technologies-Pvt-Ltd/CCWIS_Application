import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { ADOPTION_STOP_ORDER } from './adoption-280.js';

/**
 * Increment 281: the adoption planning stop's sub-steps (ADP1-35…ADP1-39, ADP2-1…ADP2-5, ADP2-30,
 * ADP2-34, ADP3-1…ADP3-5, ADP3-7…ADP3-10, ADP3-12…ADP3-14, ADP3-16…ADP3-19).
 */

const box = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });
const SELECT_YES_NO = 'Please select Yes/No';

/**
 * Planning form v3 (v2 is increment 280's). The five sub-steps of the video are Adoption efforts,
 * Emotional ties, Narrative, Applicable child assessment (the IV-E assessment, read from
 * eligibility) and the Disclosure checklist (its own form). New in v3: the significant emotional ties
 * grid (ADP1-37…ADP2-4): one row per tie, a provider found with the provider search (its provider ID,
 * name and the placement structure picked) or another person by name, with the relationship to and
 * the importance to the child. The notes and the history are rich text (HTML, sanitised on save).
 * Each sub-step is saved on its own as a draft; what makes a sub-step complete is the decision table
 * `casework.adoption-planning-complete`, so the required markers here only flag the fields.
 */
export const ADOPTION_PLANNING_V3: FormDefinition = {
  key: 'casework.adoption-planning',
  version: 3,
  sections: [
    {
      key: 'efforts',
      label: 'Adoption efforts',
      fields: [
        box(
          'effortsWithoutAssistance',
          'Reasonable but unsuccessful efforts have been made to place the child without assistance',
        ),
        box('exceptionGranted', "Exception granted in the child's best interests"),
        {
          key: 'exceptionGrantedAt',
          label: "Date and time the exception was granted in the child's best interests",
          type: 'datetime',
          visibleWhen: { field: 'exceptionGranted', equals: true },
        },
        { key: 'effortsNotes', label: 'Notes', type: 'textarea', maxLength: 20000 },
        {
          key: 'effortsWithoutSubsidy',
          label: 'Efforts to place the child without subsidy',
          type: 'grid',
          addLabel: 'Add effort',
          columns: [
            { key: 'effortOn', label: 'Effort date', type: 'date', required: true },
            { key: 'type', label: 'Type of effort', type: 'text', maxLength: 2000 },
            { key: 'notes', label: 'Notes', type: 'text', maxLength: 4000 },
          ],
        },
      ],
    },
    {
      key: 'ties',
      label: 'Emotional ties',
      fields: [
        box(
          'livingWithResource',
          'Child is living with resource parent(s), relative(s) or friends and the local department holds custody',
        ),
        box('familyCommitted', 'Prospective adoptive family is deeply committed to the child'),
        { key: 'tiesNotes', label: 'Notes', type: 'textarea', maxLength: 4000 },
        {
          key: 'significantTies',
          label: 'Significant emotional ties',
          type: 'grid',
          addLabel: 'Add',
          columns: [
            {
              key: 'source',
              label: 'Provider or other',
              type: 'select',
              codeTable: 'emotional-tie-source',
              required: true,
            },
            /** The provider record (uuid) and its provider ID, when the source is a provider. */
            { key: 'providerId', label: 'Provider record', type: 'text', maxLength: 64 },
            { key: 'providerExternalId', label: 'Provider ID', type: 'text', maxLength: 100 },
            { key: 'placementStructure', label: 'Placement structure', type: 'text', maxLength: 100 },
            { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 200 },
            { key: 'relationship', label: 'Relationship to child', type: 'text', maxLength: 2000 },
            { key: 'importance', label: 'Importance to child', type: 'text', maxLength: 2000 },
          ],
        },
      ],
    },
    {
      key: 'narrative',
      label: 'Narrative',
      fields: [
        { key: 'planBeginOn', label: 'Adoption plan begin date', type: 'date', required: true },
        {
          key: 'history',
          label: 'Bio-psycho-socio-cultural history for child presentation and disclosure',
          type: 'textarea',
          required: true,
          maxLength: 50000,
        },
      ],
    },
  ],
};

/**
 * The 20 items of the video's disclosure checklist (ADP2-34, ADP3-3) word for word, in its order,
 * with generic wording ("the agency" for the state department). The keys are v2's, so v2 answers
 * carry over.
 */
const DISCLOSURE_ITEMS_V3: readonly (readonly [string, string])[] = [
  [
    'undiagnosed',
    'Explain to the family that the child being placed may have undiagnosed mental, physical, or emotional problem',
  ],
  ['medication', 'Provided written information to the family pertaining to known medication history of the child'],
  [
    'physicalAbuse',
    'Provide written information to the family regarding any known physical abuse experiences in which the child was the victim',
  ],
  [
    'otherChildren',
    "Provided written information to the family pertaining to other children born to the child's biological parents",
  ],
  ['placements', 'Provided written information to the family pertaining to all known out-of-home placements'],
  [
    'cannotReturn',
    'Provided written information to the family pertaining to why the child was unable to return to his/her family of origin',
  ],
  [
    'sexualAbuse',
    'Provided written information to the family regarding any known sexual abuse experiences in which the child was the victim',
  ],
  [
    'birthFamily',
    "Provided written information to the family pertaining to child's relationship with his/her birth family",
  ],
  [
    'neglect',
    'Provided written information to the family regarding any known neglect experiences in which child was the victim',
  ],
  ['searchReunion', 'Discussed post adoptive search and reunion service with the family'],
  [
    'abuseByChild',
    'Provided written information to the family regarding any known physical abuse perpetrated by the child on others',
  ],
  ['lifebook', 'Provide available Lifebook information'],
  [
    'addiction',
    "Provided written information to the family pertaining to any known alcohol, drug addiction the child's birth parent may have had",
  ],
  [
    'sexualAbuseByChild',
    'Provided written information to the family regarding any sexual abuse perpetrated by the child on others',
  ],
  ['schooling', "Provided written information to the family pertaining to the child's schooling"],
  ['acaForm', 'Complete the applicable Child Assessment Request Form and upload the form to the documents'],
  [
    'nonIdentifying',
    'Provided the family with all available non identifying information on the birth of the child (in writing)',
  ],
  ['custodyReasons', "Provided reasons and the date the child came into the agency's custody"],
  [
    'familyHealth',
    "Provided written information to the family pertaining to physical health, mental health, and hospitalization history of the child's biological family",
  ],
  [
    'childHealth',
    'Provided written information to the family pertaining to physical health, mental health and hospitalization history of the child',
  ],
];

/**
 * Disclosure checklist v3 (ADP2-34, ADP3-1…ADP3-4): the video's wording; Remarks stay when an item is
 * No (v2); the sibling information and the list of documents uploaded (new). Every Yes/No is
 * required to submit; a draft keeps what is given ("Saved as a draft; N answers missing", D14).
 */
export const ADOPTION_DISCLOSURE_V3: FormDefinition = {
  key: 'casework.adoption-disclosure',
  version: 3,
  sections: [
    {
      key: 'disclosure',
      label: 'Disclosure details',
      fields: [
        { key: 'disclosedOn', label: 'Disclosure creation date', type: 'date', required: true },
        {
          key: 'disclosedTo',
          label: 'Person(s) information disclosed to',
          type: 'textarea',
          required: true,
          maxLength: 2000,
        },
      ],
    },
    {
      key: 'completedBy',
      label: 'Disclosure completed by',
      fields: [
        {
          key: 'completedBy',
          label: 'Worker',
          type: 'text',
          required: true,
          prefill: 'user.name',
          maxLength: 200,
        },
        { key: 'localDepartment', label: 'Local department', type: 'text', maxLength: 200 },
        { key: 'nonStaff', label: 'Non-staff member', type: 'text', maxLength: 200 },
      ],
    },
    {
      key: 'checklist',
      label: 'Disclosed checklist items',
      fields: DISCLOSURE_ITEMS_V3.flatMap(([key, label]) => [
        {
          key,
          label,
          type: 'radio',
          codeTable: 'yes-no',
          required: true,
          requiredMessage: SELECT_YES_NO,
        } satisfies FieldDefinition,
        {
          key: `${key}Remarks`,
          label: 'Remarks',
          type: 'textarea',
          required: true,
          maxLength: 2000,
          visibleWhen: { field: key, equals: 'no' },
        } satisfies FieldDefinition,
      ]),
    },
    {
      key: 'siblings',
      label: 'Siblings and documents',
      fields: [
        { key: 'siblingCount', label: 'Number of siblings', type: 'number', min: 0, max: 30 },
        {
          key: 'siblingInformation',
          label: 'Information (name, age, …)',
          type: 'textarea',
          maxLength: 4000,
        },
        {
          key: 'documentsList',
          label:
            'Please provide the list of documents pertaining to the child and the biological family uploaded to the documents',
          type: 'textarea',
          maxLength: 4000,
        },
      ],
    },
  ],
};

/**
 * What makes each sub-step of the adoption planning stop complete (ADP3-5), and which must be
 * complete before the planning is submitted for approval. One row per sub-step (COLLECT).
 * - `required`: 1 = the planning cannot be submitted until the sub-step is complete; 0 = it is shown
 *   but not needed. The Applicable child assessment is 0 by default (decision Q5): an agency that
 *   wants an approved IV-E applicable child assessment before submission sets it to 1.
 * - `condition`: `;` separates conditions that must all hold; `|` separates alternatives; `+` joins
 *   answers that must all be given. An answer is given when it is ticked, filled, or a grid with a
 *   row. `@aca-approved` is the fact that the child's IV-E applicable child assessment is approved.
 *   The disclosure checklist is complete when its form's required answers are all given.
 * - Adoption efforts: reasonable efforts with at least one effort to place without subsidy, or the
 *   exception in the child's best interests with its date (ADP1-36: one or the other).
 */
export const ADOPTION_PLANNING_COMPLETE: DecisionTable = {
  key: 'casework.adoption-planning-complete',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['program'],
  outputs: ['subStep', 'order', 'label', 'required', 'condition'],
  rules: [
    {
      id: 'efforts',
      when: [{ eq: 'adoption' }],
      then: {
        subStep: 'efforts',
        order: 1,
        label: 'Adoption efforts',
        required: 1,
        condition: 'effortsWithoutAssistance+effortsWithoutSubsidy|exceptionGranted+exceptionGrantedAt',
      },
    },
    {
      id: 'ties',
      when: [{ eq: 'adoption' }],
      then: {
        subStep: 'ties',
        order: 2,
        label: 'Emotional ties',
        required: 1,
        condition: 'livingWithResource|familyCommitted|significantTies',
      },
    },
    {
      id: 'narrative',
      when: [{ eq: 'adoption' }],
      then: {
        subStep: 'narrative',
        order: 3,
        label: 'Narrative',
        required: 1,
        condition: 'planBeginOn;history',
      },
    },
    {
      id: 'aca',
      when: [{ eq: 'adoption' }],
      then: {
        subStep: 'aca',
        order: 4,
        label: 'Applicable child assessment',
        required: 0,
        condition: '@aca-approved',
      },
    },
    {
      id: 'disclosure',
      when: [{ eq: 'adoption' }],
      then: {
        subStep: 'disclosure',
        order: 5,
        label: 'Disclosure checklist',
        required: 1,
        condition: '@disclosure-answered',
      },
    },
  ],
};

/**
 * The planning notices (ADP1-35, ADP3-10; defect D15): shown inline on the stop when they apply,
 * never as a pop-up on every open. `settings` lists the placement settings that are resource homes
 * (the resource-home notice shows when the child's current placement is not one of them).
 */
export const ADOPTION_PLANNING_NOTICES: DecisionTable = {
  key: 'casework.adoption-planning-notices',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['program'],
  outputs: ['notice', 'message', 'settings'],
  rules: [
    {
      id: 'resource-home',
      when: [{ eq: 'adoption' }],
      then: {
        notice: 'resource-home',
        message:
          'Please verify that the child is in a resource home. If not, complete the placement referral and send it to the placement unit.',
        settings: 'foster-family-relative|foster-family-non-relative|pre-adoptive-home',
      },
    },
    {
      id: 'reasonable-efforts',
      when: [{ eq: 'adoption' }],
      then: {
        notice: 'reasonable-efforts',
        message: "Please complete the 'Reasonable efforts' section of the family planning document.",
        settings: '',
      },
    },
    {
      id: 'emotional-ties',
      when: [{ eq: 'adoption' }],
      then: {
        notice: 'emotional-ties',
        message:
          'Please enter data in the Emotional ties sub-step, to record information pertinent to IV-E adoption determinations.',
        settings: '',
      },
    },
  ],
};

/**
 * Stop order v2: the adoption planning stop is complete when the planning is approved (the
 * disclosure checklist's approval approves the whole planning step, ADP3-18).
 */
export const ADOPTION_STOP_ORDER_V2: DecisionTable = {
  ...ADOPTION_STOP_ORDER,
  version: 2,
  rules: ADOPTION_STOP_ORDER.rules.map((r) =>
    r.id === 'adoption-planning' ? { ...r, then: { ...r.then, complete: 'planning-approved' } } : r,
  ),
};

export const ADOPTION_281_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'emotional-tie-source',
    label: 'Significant emotional tie',
    values: [
      { key: 'provider', label: 'Provider' },
      { key: 'other', label: 'Other' },
    ],
  },
];
