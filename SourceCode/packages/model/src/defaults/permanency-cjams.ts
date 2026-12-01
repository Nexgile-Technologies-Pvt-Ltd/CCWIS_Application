import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { GAP_APPLICATION, GAP_GUARDIAN_RELATIONSHIP } from './guardianship-269.js';
import { GAP_DISCLOSURE } from './guardianship-270.js';

/**
 * Increment 178: the CJAMS adoption planning steps and disclosure checklist (FD 07 §8-12; MAP
 * r287-410; S-ADP r65-85), the GAP application and disclosure checklist (FD 06; MAP r450-480;
 * S-GAP r74-87) and the permanency plan questions (MAP r262-285; S-ADP r47-50). They are
 * configurable forms (rules are data); the wording follows the sources without state citations.
 */
const yesNo = (key: string, label: string, required = true): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required,
});
const box = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });
const date = (key: string, label: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'date',
  required,
});
const textarea = (key: string, label: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  required,
});

/** The 20 Yes/No items of the CJAMS adoption Disclosure Checklist (MAP r379-410); Remarks when No. */
const DISCLOSURE_ITEMS: readonly (readonly [string, string])[] = [
  ['undiagnosed', 'Possible undiagnosed problems were disclosed'],
  ['medication', 'Medication history was disclosed'],
  ['physicalAbuse', "The child's physical abuse experiences were disclosed"],
  ['otherChildren', 'Information about other children of the birth parents was disclosed'],
  ['placements', 'All known out-of-home placements were disclosed'],
  ['cannotReturn', 'Why the child cannot return home was disclosed'],
  ['sexualAbuse', "The child's sexual abuse experiences were disclosed"],
  ['birthFamily', "The child's relationship with the birth family was disclosed"],
  ['neglect', "The child's neglect experiences were disclosed"],
  ['searchReunion', 'Post-adoptive search and reunion was discussed'],
  ['abuseByChild', 'Physical abuse by the child on others was disclosed'],
  ['lifebook', 'The lifebook was provided'],
  ['addiction', "The birth parents' alcohol or drug addiction was disclosed"],
  ['sexualAbuseByChild', 'Sexual abuse by the child on others was disclosed'],
  ['schooling', 'Schooling was disclosed'],
  ['acaForm', 'The applicability request form was uploaded'],
  ['nonIdentifying', 'Non-identifying birth information was disclosed'],
  ['custodyReasons', 'The reasons for and date of custody were disclosed'],
  ['familyHealth', "The birth family's physical and mental health and hospitalizations were disclosed"],
  ['childHealth', "The child's physical and mental health and hospitalizations were disclosed"],
];

export const ADOPTION_DISCLOSURE_V2: FormDefinition = {
  key: 'casework.adoption-disclosure',
  // v2 (increment 178): the CJAMS checklist replaces the seven checkboxes.
  version: 2,
  sections: [
    {
      key: 'disclosure',
      label: 'Disclosure',
      fields: [
        date('disclosedOn', 'Disclosure creation date', true),
        { key: 'disclosedTo', label: 'Person(s) information disclosed to', type: 'text', required: true },
        { key: 'completedBy', label: 'Disclosure completed by (worker)', type: 'text', required: true },
        { key: 'localDepartment', label: 'Local department', type: 'text' },
        { key: 'nonStaff', label: 'Non-staff member', type: 'text' },
      ],
    },
    {
      key: 'checklist',
      label: 'Disclosure checklist',
      fields: DISCLOSURE_ITEMS.flatMap(([key, label]) => [
        yesNo(key, label),
        {
          key: `${key}Remarks`,
          label: `Remarks: ${label}`,
          type: 'textarea',
          required: true,
          visibleWhen: { field: key, equals: 'no' },
        } satisfies FieldDefinition,
      ]),
    },
    {
      key: 'siblings',
      label: 'Siblings',
      fields: [
        { key: 'siblingCount', label: 'Number of siblings', type: 'number', min: 0, max: 30 },
        textarea('siblingInformation', 'Sibling information'),
      ],
    },
  ],
};

/** The adoption planning steps (MAP r287-330): TPR recommendation, efforts, emotional ties, narrative. */
export const ADOPTION_PLANNING: FormDefinition = {
  key: 'casework.adoption-planning',
  version: 1,
  sections: [
    {
      key: 'tpr',
      label: 'TPR recommendation',
      fields: [
        box(
          'inCare15of22',
          'Child in care 15 out of the last 22 months / Court has waived reunification efforts',
        ),
        box('parentUnknown', 'Information for either parent is unknown'),
        {
          key: 'recommendationReason',
          label: 'Reason for recommendation',
          type: 'select',
          codeTable: 'tpr-recommendation-reason',
          required: true,
        },
      ],
    },
    {
      key: 'efforts',
      label: 'Adoption efforts',
      fields: [
        box(
          'effortsWithoutAssistance',
          'Reasonable but unsuccessful efforts have been made to place the child without assistance',
        ),
        box('exceptionGranted', "Exception granted in child's best interests"),
        {
          key: 'exceptionGrantedAt',
          label: "Date and time the exception was granted in the child's best interests",
          type: 'datetime',
          visibleWhen: { field: 'exceptionGranted', equals: true },
        },
        textarea('effortsNotes', 'Notes'),
        {
          key: 'effortsWithoutSubsidy',
          label: 'Efforts to place the child without subsidy',
          type: 'grid',
          addLabel: 'Add an effort',
          columns: [
            { key: 'effortOn', label: 'Effort date', type: 'date', required: true },
            { key: 'type', label: 'Type of effort', type: 'text' },
            { key: 'notes', label: 'Notes', type: 'text' },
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
          'Child is living with resource parent(s), relative(s) or friends and the agency holds custody',
        ),
        box('familyCommitted', 'Prospective adoptive family is deeply committed to the child'),
        textarea('tiesNotes', 'Notes'),
      ],
    },
    {
      key: 'narrative',
      label: 'Narrative',
      fields: [
        date('planBeginOn', 'Adoption plan begin date', true),
        textarea('history', 'Bio-psycho-socio-cultural history for child presentation and disclosure', true),
      ],
    },
  ],
};

// Increment 269: the GAP application's acknowledgements and form (v3) are in guardianship-269.ts.

// Increment 270: the GAP disclosure checklist (v2, the video's sixteen items) is in guardianship-270.ts.

// Increment 235: the permanency plan questions are in permanency-b10.ts (v2, the ten B10 questions).

/** A GAP document (application, disclosure) the supervisor approves (S-GAP r77-78, r85-87). */
export const GAP_DOCUMENT_FLOW: WorkflowDefinition = {
  key: 'casework.gap-document',
  version: 1,
  initial: 'none',
  states: [
    { key: 'none', label: 'Not sent' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['none', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: ['recorded'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

// Increment 184: `yes-no-na` (the GAP disclosure answers) is the one table of increment 170
// (ive-outcome.ts); a second copy here made the product defaults hold the key twice.
export const PERMANENCY_CJAMS_CODE_TABLES: readonly CodeTableDefault[] = [
  // Increment 269 (GAP1-20): the guardians' relationship, maternal and paternal.
  GAP_GUARDIAN_RELATIONSHIP,
  {
    key: 'gap-applicant-type',
    label: 'Applicant',
    values: [
      { key: 'resource-parent', label: 'I am an approved resource parent' },
      { key: 'kinship-placement', label: 'I am an approved kinship placement' },
    ],
  },
  {
    // "Placed 15 of last 22 Months" is seen (S-ADP r65); the rest are PLACEHOLDERS (Q178-1, ref 23).
    key: 'tpr-recommendation-reason',
    label: 'Reason for recommendation',
    // Increment 280 (ADP1-30): the first six are the values the video shows, in its order; the list
    // went on below them (not shown), so the rest are the earlier values and placeholders (Q178-1).
    values: [
      { key: 'abandoned-infant', label: 'Abandoned infant' },
      { key: 'mental-injury-abuse', label: 'Mental injury – abuse' },
      { key: 'mental-injury-neglect', label: 'Mental injury – neglect' },
      { key: 'neglect', label: 'Neglect' },
      { key: 'parent-convicted-violent-crime', label: 'Parent convicted of applicable crime of violence' },
      { key: 'physical-abuse', label: 'Physical abuse' },
      { key: 'placed-15-of-22', label: 'Placed 15 of last 22 months' },
      { key: 'sexual-abuse', label: 'Sexual abuse' },
      { key: 'aggravated', label: 'Aggravated circumstances' },
      { key: 'other', label: 'Other' },
    ],
  },
];

export const PERMANENCY_CJAMS_FORMS = [
  ADOPTION_DISCLOSURE_V2,
  ADOPTION_PLANNING,
  GAP_APPLICATION,
  GAP_DISCLOSURE,
] as const;

/**
 * Case Connect prerequisites (FD 15 ¶95-96, FD 16): the reference asks an unsafe safety assessment
 * before Case Connect. Product owner 2026-11-05 (OOH Q-1): keep it an agency setting, ON by default
 * (v2); an agency that connects for services alone turns it off by a change package.
 */
export const CASE_CONNECT_PREREQUISITES: DecisionTable = {
  key: 'investigation.case-connect-prerequisites',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['check'],
  outputs: ['blocking'],
  rules: [
    { id: 'unsafe-safe-c', when: [{ eq: 'unsafe-safe-c' }], then: { blocking: true } },
    { id: 'other', when: [{ any: true }], then: { blocking: false } },
  ],
};
