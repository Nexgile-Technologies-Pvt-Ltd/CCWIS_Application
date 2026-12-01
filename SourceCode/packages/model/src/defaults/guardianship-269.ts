import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 269 (GAP1-20): the 17 acknowledgements of the guardianship application, each a required
 * check box, in the training video's wording. State regulation cites are replaced by "as state rules
 * define"; "local department" is "local office"; a child placing agency is spelled out.
 */
export const GAP_ACKNOWLEDGEMENTS: readonly (readonly [string, string])[] = [
  [
    'relative',
    'Relative caregiver(s) understand that they are a relative for the purposes of custody and guardianship as state rules define.',
  ],
  [
    'ruledOut',
    'Relative caregiver(s) acknowledge that reunification and adoption have been discussed and ruled out as permanency plans.',
  ],
  [
    'sixMonths',
    'Relative caregiver(s) understand that they must be fully approved as a resource home for six consecutive months during which the child has resided with the relative caregiver without interruption.',
  ],
  [
    'homeStudy',
    'Relative caregiver(s) have completed or are in the process of completing a comprehensive home study.',
  ],
  [
    'clearances',
    'Relative caregiver(s) understand that if they are a child placing agency provider, they must complete criminal and child protective clearances under the authorization of the local office.',
  ],
  [
    'healthRelease',
    'Relative caregiver(s) completed an authorization for release of health (medical and mental health) information.',
  ],
  [
    'commitment',
    'Relative caregiver(s) demonstrate a strong commitment to caring permanently for the child and a strong attachment is evident between the child and the relative caregiver.',
  ],
  [
    'safeHome',
    'Relative caregiver(s) are willing to provide a safe and stable home that promotes the health, well-being and permanency of the child.',
  ],
  [
    'careTo18',
    'Relative caregiver(s) understand that they must provide primary care and supervision of the child until the child reaches 18 years old or up to 21 years old.',
  ],
  [
    'support',
    'Relative caregiver(s) understand that they must have an independent means of financial support for themselves and their family other than the guardianship assistance payment.',
  ],
  [
    'benefits',
    'Relative caregiver(s) agree to apply for social security and child support benefits that the child may be eligible for and to report the guardianship subsidy as income to the social security office.',
  ],
  [
    'notifyBenefits',
    'Relative caregiver(s) agree to notify the local office of the application and receipt of social security and child support benefits on behalf of the child.',
  ],
  [
    'notifyChanges',
    'Relative caregiver(s) agree to notify the local office of any change in placement and/or circumstances.',
  ],
  [
    'annual',
    'Relative caregiver(s) understand that an annual reconsideration must be completed to continue the guardianship assistance payment.',
  ],
  [
    'suspension',
    'Relative caregiver(s) understand that the guardianship assistance can be suspended or terminated as state rules define.',
  ],
  [
    'beforeAward',
    'Relative caregiver(s) will enter into a guardianship assistance agreement prior to the award of custody and guardianship by the court to receive the assistance payment.',
  ],
  [
    'discussed',
    'Relative caregiver(s) and the caseworker have discussed the requirements and the expectations for participating in the guardianship assistance program.',
  ],
];

/**
 * Increment 269 (GAP1-21): the "Right to appeal" text of the application. It is a guidance field of
 * the configurable form, so an agency words it for its own appeal rules by a change package.
 */
export const GAP_RIGHT_TO_APPEAL =
  'The relative caregiver(s) have received notice of their right to request a contested case hearing, as state rules define, if they disagree with a decision of the local office regarding the child’s eligibility for guardianship assistance, or the amount, duration or frequency of the guardianship assistance to be provided under the agreement. The relative caregiver(s) have the right to be represented by legal counsel at their own expense in any appeal proceeding.';

const required = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'checkbox',
  required: true,
  requiredMessage: 'Tick this acknowledgement',
});
const date = (key: string, label: string, isRequired = false): FieldDefinition => ({
  key,
  label,
  type: 'date',
  required: isRequired,
});

/**
 * The guardianship application (S-GAP r74-78; increment 178). v3 (increment 269, GAP1-18…1-22):
 * the guardians themselves come from the placement provider (identity block, not the form); the
 * relationships use the maternal / paternal list; the 17 acknowledgements are required in the
 * video's wording; the right to appeal and the acknowledgement are shown; the applicant is two
 * check boxes, at least one ticked; the signature dates are the primary guardian's (required), the
 * secondary guardian's (required by the server when there is a secondary guardian) and the
 * director's or designee's (required). The drawn or typed signatures are captured beside the form
 * (`application_signatures`); "signed on paper" means the signed application is uploaded after it is
 * sent (the supervisor cannot approve it before).
 */
export const GAP_APPLICATION: FormDefinition = {
  key: 'casework.gap-application',
  version: 3,
  sections: [
    {
      key: 'guardians',
      label: 'Relationships and successor guardian',
      fields: [
        {
          key: 'primaryRelationship',
          label: 'Primary guardian relationship',
          type: 'select',
          codeTable: 'gap-guardian-relationship',
          required: true,
        },
        {
          key: 'secondaryRelationship',
          label: 'Secondary guardian relationship',
          type: 'select',
          codeTable: 'gap-guardian-relationship',
        },
        { key: 'successorGuardian', label: 'Successor guardian', type: 'text', maxLength: 200 },
        { key: 'successorProviderId', label: 'Successor guardian provider ID', type: 'text', maxLength: 40 },
      ],
    },
    {
      key: 'acknowledgements',
      label: 'Eligibility acknowledgements',
      fields: [
        ...GAP_ACKNOWLEDGEMENTS.map(([k, l]) => ({ ...required(k, l), width: 'full' as const })),
        date('planningMeetingOn', 'Date of planning meeting', true),
      ],
    },
    {
      key: 'application',
      label: 'Right to appeal and acknowledgement',
      fields: [
        {
          key: 'rightToAppeal',
          label: 'Right to appeal',
          type: 'guidance',
          text: GAP_RIGHT_TO_APPEAL,
          width: 'full',
        },
        {
          key: 'acknowledgement',
          label: 'Acknowledgement',
          type: 'guidance',
          text: 'I/We understand the signing of this document constitutes an application for the guardianship assistance program.',
          width: 'full',
        },
        {
          key: 'approvedResourceParent',
          label: 'I am an approved resource parent',
          type: 'checkbox',
          required: true,
          requiredUnless: ['approvedKinshipPlacement'],
          requiredMessage: 'Tick at least one: approved resource parent or approved kinship placement',
        },
        { key: 'approvedKinshipPlacement', label: 'I am an approved kinship placement', type: 'checkbox' },
      ],
    },
    {
      key: 'signatureDates',
      label: 'Signature dates',
      fields: [
        date('primarySignedOn', 'Primary guardian date', true),
        date('secondarySignedOn', 'Secondary guardian date'),
        date('directorSignedOn', 'Director or designee date', true),
        {
          key: 'signedOnPaper',
          label: 'Signed on paper: the signed application will be uploaded after it is sent for approval',
          type: 'checkbox',
          width: 'full',
        },
      ],
    },
  ],
};

/**
 * Increment 269 (GAP1-20; Q176-4): the guardian's relationship to the child, with the maternal and
 * paternal values the video uses. PLACEHOLDER list beyond the values seen ("Maternal Uncle",
 * "Maternal Aunt"); an agency changes it by a change package.
 */
export const GAP_GUARDIAN_RELATIONSHIP: CodeTableDefault = {
  key: 'gap-guardian-relationship',
  label: 'Guardian relationship to the child',
  values: [
    { key: 'maternal-grandmother', label: 'Maternal Grandmother' },
    { key: 'maternal-grandfather', label: 'Maternal Grandfather' },
    { key: 'paternal-grandmother', label: 'Paternal Grandmother' },
    { key: 'paternal-grandfather', label: 'Paternal Grandfather' },
    { key: 'maternal-aunt', label: 'Maternal Aunt' },
    { key: 'maternal-uncle', label: 'Maternal Uncle' },
    { key: 'paternal-aunt', label: 'Paternal Aunt' },
    { key: 'paternal-uncle', label: 'Paternal Uncle' },
    { key: 'maternal-cousin', label: 'Maternal Cousin' },
    { key: 'paternal-cousin', label: 'Paternal Cousin' },
    { key: 'adult-sibling', label: 'Adult Sibling' },
    { key: 'step-parent', label: 'Step-Parent' },
    { key: 'other-relative', label: 'Other Relative' },
    { key: 'godparent', label: 'Godparent' },
    { key: 'family-friend', label: 'Family Friend' },
  ],
};
