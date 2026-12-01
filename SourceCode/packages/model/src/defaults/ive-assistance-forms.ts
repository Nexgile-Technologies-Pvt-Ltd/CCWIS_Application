import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';

/** Forms of the IV-E adoption and guardianship assistance determinations (increment 171; see ive-assistance.ts). */
const yesNo = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  ...extra,
});
const date = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'date',
  ...extra,
});
const text = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 2000,
  ...extra,
});

/** The Applicable Child Assessment the case worker completes (mapping rows 331–378; S3 Adoption r72). */
export const IVE_ACA_FORM: FormDefinition = {
  key: 'ive.aca',
  version: 1,
  sections: [
    {
      key: 'status',
      label: 'A. Child Status Information',
      fields: [
        date('agreementSignOn', 'Federal Fiscal Year Adoption Assistance Agreement Sign Date', {
          required: true,
        }),
        yesNo('inCare60', 'Has the child been in care 60 months or more?', { required: true }),
        yesNo(
          'siblingOfApplicable',
          'Is the child a sibling to a child who qualifies as an applicable child by age or length of care and is being placed in the same adoptive home?',
        ),
        text('siblingInfo', 'Sibling information', {
          visibleWhen: { field: 'siblingOfApplicable', equals: 'yes' },
        }),
      ],
    },
    {
      key: 'placement',
      label: 'B. Placement and Medical Information',
      fields: [
        yesNo(
          'involuntaryCtw',
          "a. An involuntary removal in accordance with a judicial determination that is contrary to the child's welfare to remain in the home?",
        ),
        date('removalOn', 'Date of Removal', { visibleWhen: { field: 'involuntaryCtw', equals: 'yes' } }),
        date('firstCtwOrderOn', 'Date of First court order with CTW', {
          visibleWhen: { field: 'involuntaryCtw', equals: 'yes' },
        }),
        yesNo('vpa', 'b. A voluntary placement agreement?'),
        date('vpaRemovalOn', 'Child Removal Date (VPA)', { visibleWhen: { field: 'vpa', equals: 'yes' } }),
        date(
          'vpaFindingOn',
          'Date of first court order with best interest or CTW finding if converted to a dependency petition',
          {
            visibleWhen: { field: 'vpa', equals: 'yes' },
          },
        ),
        yesNo('meetsMedical', '2. Does the child meet all medical or disability requirements?', {
          required: true,
        }),
        {
          key: 'ssiAtRemoval',
          label: 'If No, a. Was child receiving SSI at removal or anytime during the current episode?',
          type: 'select',
          codeTable: 'yes-no',
          visibleWhen: { field: 'meetsMedical', equals: 'no' },
        },
        yesNo(
          'minorParent',
          '3. Is the child residing in a foster family home or childcare institution with their minor parent who was with contrary to welfare or voluntary placement agreement?',
          { required: true },
        ),
        text('minorParentInfo', 'Minor Parent Information', {
          visibleWhen: { field: 'minorParent', equals: 'yes' },
        }),
      ],
    },
    {
      key: 'special-needs',
      label: 'C. Special Needs of Child',
      fields: [
        yesNo('canReturn', '1. Can the child be returned to the home of the parent?', { required: true }),
        text(
          'returnExplain',
          'If no, explain why child cannot or should not be returned to the home of the parent',
          {
            visibleWhen: { field: 'canReturn', equals: 'no' },
          },
        ),
        yesNo('ssiMedical', '2. Does the child meet all medical disability requirements for SSI?', {
          required: true,
        }),
        {
          key: 'factors',
          label: 'OR b. One of the following special needs factors',
          type: 'multiselect',
          codeTable: 'ive-special-needs-factor',
        },
        text(
          'raceEthnicity',
          'Race or Ethnicity - Can only be in combination with one of the above factors',
          {
            visibleWhen: { field: 'factors', includes: 'race-ethnicity' },
          },
        ),
        yesNo(
          'effortsMade',
          'a. The reasonable but unsuccessful efforts made to place child without assistance',
          {
            required: true,
          },
        ),
        text('effortsText', 'Describe the efforts in detail'),
        yesNo(
          'fosterParentTies',
          'b. If instead the child is being adopted by their foster parent and has significant emotional ties with that person',
          { required: true },
        ),
        text('tiesText', 'Describe the emotional ties'),
      ],
    },
    {
      key: 'ive-status',
      label: 'D. Title IV-E Status',
      fields: [
        yesNo(
          'previousAa',
          '1. Was the child eligible for adoption assistance payment in prior adoption and is now being adopted due to adoptive parent(s) rights being terminated OR adoptive parent(s) death?',
          { required: true },
        ),
        text('previousExplain', 'If Yes, Document explanation in case record', {
          required: true,
          visibleWhen: { field: 'previousAa', equals: 'yes' },
        }),
        date('previousTprOn', 'a. Previous Adoptive Parent(s) TPR (if terminated)', {
          visibleWhen: { field: 'previousAa', equals: 'yes' },
        }),
        date('previousDeathOn', 'b. Previous Adoptive Parent(s) Death Date (if dead)', {
          visibleWhen: { field: 'previousAa', equals: 'yes' },
        }),
        yesNo('currentFcEligible', '2a. Is the child currently Title IV-E foster care eligible?', {
          required: true,
        }),
        yesNo('currentSsiEligible', '2b. Is the child currently SSI eligible?', { required: true }),
      ],
    },
  ],
};

/** The specialist's Applicability Decision (S3 Adoption r78: Section IV). */
export const IVE_ACA_DECISION_FORM: FormDefinition = {
  key: 'ive.aca-decision',
  version: 1,
  sections: [
    {
      key: 'decision',
      label: 'Applicability Decision',
      fields: [
        yesNo('afterFinalization', 'Was the ACA submitted after the adoption was finalized?', {
          required: true,
        }),
      ],
    },
  ],
};

/**
 * The adoption eligibility worksheet (FD 12 Sections A–C). Fields FD 12 inherits ("Editable") are
 * shown pre-filled from the adoption, subsidy, court and person records; the specialist may change them.
 */
export const IVE_ADOPTION_WORKSHEET: FormDefinition = {
  key: 'ive.adoption-worksheet',
  version: 1,
  sections: [
    {
      key: 'agreement',
      label: 'Section A. 1. Adoption Assistance Agreement',
      fields: [
        date('finalizedOn', 'Date of Adoption Finalization'),
        { key: 'singleParent', label: 'Single Parent Adoption Check', type: 'checkbox' },
        date('parent1SignedOn', 'Date of signature of parent 1 on Adoption Agreement'),
        date('parent2SignedOn', 'Date of signature of parent 2 on Adoption Agreement'),
        date('agencySignedOn', 'Date of Local Agency Signature on Adoption Agreement'),
        date('petitionFiledOn', 'Adoption Petition Filed Date'),
      ],
    },
    {
      key: 'special-needs',
      label: 'Section A. 2. Special Needs',
      fields: [
        yesNo('medicalCondition', '2a. Medical Condition or Disability'),
        {
          key: 'factors',
          label: '2a. Special Needs - Difficult to Place',
          type: 'multiselect',
          codeTable: 'ive-special-needs-factor',
        },
        text('raceEthnicity', 'Race or Ethnicity', {
          visibleWhen: { field: 'factors', includes: 'race-ethnicity' },
        }),
        yesNo('effortsMade', '2b. Efforts To Place Child Were Made'),
        {
          key: 'effortsDocumentedAt',
          label: 'Date And Time Of Documentation For Efforts To Place Without A Subsidy',
          type: 'datetime',
        },
        yesNo('exceptionGranted', "Exception Granted In Child's Best Interests"),
        {
          key: 'exceptionDocumentedAt',
          label: "Date And Time Of Documentation For Exception Granted In Child's Best Interests",
          type: 'datetime',
        },
        yesNo('exceptionReasonRecorded', 'Is Reason For Exception Recorded'),
        text('unsuccessfulEfforts', 'Child Adoption Unsuccessful Efforts To Place'),
        yesNo('tprBoth', '2c. TPR Granted To Both Parent'),
        date('tpr1On', 'TPR Date of Parent 1'),
        date('tpr2On', 'TPR Date of Parent 2'),
        yesNo('canReturn', 'Child Can Return To Home'),
        text('otherReason', 'Another Reason Child Could Not Return To Parent Home'),
        yesNo('qualifiedAlien', '3. Qualified alien (a child who is not a US citizen)'),
      ],
    },
    {
      key: 'section-b',
      label: 'Section B. Eligibility',
      fields: [
        yesNo('previouslyAdopted', "1. Child's Previously Adopted"),
        {
          key: 'previousIveStatus',
          label: "Child's IV-E Status Of Previous Adoption",
          type: 'select',
          codeTable: 'ive-outcome',
        },
        date('previousTprOn', 'Previous Adoptive Parent(s) TPR Date (If Terminated)'),
        date('previousDeathOn', 'Previous Adoptive Parent(s) Death Date (If Dead)'),
        yesNo('ssiEligible', '2. Child SSI Eligibility Status On Or Before Date Of Adoption?'),
        date('ssiStartOn', 'Start Date Of Receiving SSI'),
        yesNo(
          'minorParent',
          '3. Is the child the child of a minor parent in foster care and living with the minor parent prior to finalization?',
        ),
        yesNo(
          'minorParentIve',
          "Was the child's minor parent receiving IV-E foster care that covered both the child and the minor parent prior to adoption finalization?",
          { visibleWhen: { field: 'minorParent', equals: 'yes' } },
        ),
      ],
    },
    {
      key: 'section-c',
      label: 'Section C. Title IV-E',
      fields: [date('assistanceStartOn', 'Start Date Of Adoption Assistance')],
    },
  ],
};

const guardian = (p: string, label: string): FieldDefinition[] => [
  { key: `${p}Name`, label: `${label} Name`, type: 'text', maxLength: 200 },
  date(`${p}AgreementSignedOn`, 'Agreement Signed Date'),
  { key: `${p}HouseholdMembers`, label: 'No. of HH Members', type: 'number', min: 0, max: 30 },
  yesNo(`${p}IsRelative`, 'Is Relative'),
  { key: `${p}Relationship`, label: 'Relationship', type: 'select', codeTable: 'relationship-type' },
];
const safety = (p: string, label: string): FieldDefinition[] => [
  {
    key: `${p}Approver`,
    label: `${label}: Foster Home Approver and Person Name`,
    type: 'text',
    maxLength: 200,
  },
  date(`${p}BirthOn`, `${label}: DOB`),
  date(`${p}FbiOn`, `${label}: Date of FBI Criminal History`),
  date(`${p}StateOn`, `${label}: Date of State Criminal History Background`),
  date(`${p}RegistryOn`, `${label}: Date of Child Abuse and Maltreatment Data base check`),
];

/** The GAP eligibility worksheet (FD 13 img5, img7, img6, img3, img2, img1, img4). */
export const IVE_GAP_WORKSHEET: FormDefinition = {
  key: 'ive.gap-worksheet',
  version: 1,
  sections: [
    {
      key: 'general',
      label: 'General Requirements',
      fields: [
        date('homeApprovalOn', 'Date of Home Approval'),
        { key: 'decreeAt', label: 'Date and Time of Guardianship Decree / Court Order', type: 'datetime' },
        date('applicationOn', 'Guardianship Application Date'),
        date('latestPlacementOn', 'Latest Foster Care Placement Start Date with Prospective Guardian'),
      ],
    },
    { key: 'primary', label: 'Primary Guardian', fields: guardian('primary', 'Primary Guardian') },
    {
      key: 'secondary',
      label: 'Secondary Guardian',
      fields: [
        ...guardian('secondary', 'Secondary Guardian'),
        yesNo('secondaryLivingWith', 'Living with Guardian'),
      ],
    },
    {
      key: 'successor',
      label: 'Successor Guardian',
      fields: [
        { key: 'successorName', label: 'Successor Guardian Name', type: 'text', maxLength: 200 },
        { key: 'successorId', label: 'Successor Guardian Id', type: 'text', maxLength: 40 },
        date('successorAddendumOn', 'Date of Successor Addendum'),
      ],
    },
    {
      key: 'safety',
      label: 'Safety and Appropriateness',
      fields: [
        ...safety('primarySafety', 'Primary Guardian'),
        ...safety('secondarySafety', 'Secondary Guardian'),
      ],
    },
    {
      key: 'reimbursement',
      label: 'Title IV-E Reimbursement',
      fields: [
        yesNo(
          'removedPursuant',
          "1a. The child has been removed from the child's home pursuant to a VPA or a court determination of contrary to the welfare or best interest",
        ),
        {
          key: 'removalType',
          label: 'Indicate Type Of Removal',
          type: 'radio',
          codeTable: 'ive-gap-removal-type',
          visibleWhen: { field: 'removedPursuant', equals: 'yes' },
        },
        date('removalOn', 'Date of Removal (Court Order)', {
          visibleWhen: { field: 'removedPursuant', equals: 'yes' },
        }),
        {
          key: 'fcEligible6Months',
          label:
            '1b. The child was eligible for Title IV-E foster care maintenance payments while residing with the prospective relative guardian for at least six consecutive months prior to application for guardianship assistance',
          type: 'select',
          codeTable: 'yes-no',
        },
        {
          key: 'siblingException',
          label: '2. Sibling Exception for Title IV-E Eligibility',
          type: 'radio',
          codeTable: 'ive-gap-sibling',
        },
      ],
    },
  ],
};

/** The 18–21 redetermination (FD 12 img4, img15): the conditions come from the person record. */
export const IVE_ASSISTANCE_REDETERMINATION: FormDefinition = {
  key: 'ive.assistance-redetermination',
  version: 1,
  sections: [
    {
      key: 'client',
      label: 'Client Information',
      fields: [
        yesNo('disabilityDocumented', 'Is Documented Physical and Mental Disability'),
        date('documentationReceivedOn', 'Date the family submitted the redetermination documentation'),
      ],
    },
  ],
};

export const IVE_ASSISTANCE_FORMS = [
  IVE_ACA_FORM,
  IVE_ACA_DECISION_FORM,
  IVE_ADOPTION_WORKSHEET,
  IVE_GAP_WORKSHEET,
  IVE_ASSISTANCE_REDETERMINATION,
] as const;
