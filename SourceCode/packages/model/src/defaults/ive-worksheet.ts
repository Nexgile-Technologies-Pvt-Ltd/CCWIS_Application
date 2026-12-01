import type { FieldDefinition, FormDefinition, SectionDefinition } from '@ccwis/engine-forms';

/**
 * Title IV-E foster care worksheets in the CJAMS steps (FD 11 "Legal, AFDC Relatedness, Placement,
 * Other criteria"; increment 170). Only what the IV-E specialist enters is on the form: removal,
 * court, person and placement facts are inherited live from the case (a changed person profile
 * changes the result, S3 TitleIV-E_Foster_care r54–60) and shown beside the form. The Placement
 * step of the initial determination has nothing to enter (FD 11: "shows the child's placement /
 * living arrangement information from the service case").
 *
 * Fields CJAMS inherits from court-order language the product's court module does not record (order
 * signed by the judge, delay of placement, emergency) are entered here; see increment-170.md.
 */
const yesNo = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  ...extra,
});

/** "Is IV-E agency responsible for placement and care?" (FD 11 img33, required; 42 U.S.C. 672(a)(2)(B)). */
const AGENCY_RESPONSIBLE = yesNo('agencyResponsible', 'Is IV-E agency responsible for placement and care?', {
  required: true,
});
const COURT_ORDER_SIGNED = yesNo('courtOrderSigned', 'Is the court order signed by the Judge?');

/** Other criteria › SSI/SSA Data (FD 11 img40): no field is marked required in CJAMS. */
const SSI_SSA: SectionDefinition = {
  key: 'ssi',
  label: 'Other criteria: SSI/SSA data',
  fields: [
    yesNo('ssiReceiving', 'Is the child receiving SSI or SSA during review period?'),
    {
      key: 'ssiType',
      label: 'Type of benefit',
      type: 'select',
      codeTable: 'ive-ssi-type',
      visibleWhen: { field: 'ssiReceiving', equals: 'yes' },
    },
    {
      key: 'ssiAmountCents',
      label: 'Amount of Benefit',
      type: 'currency',
      min: 0,
      visibleWhen: { field: 'ssiReceiving', equals: 'yes' },
    },
    {
      key: 'agencyPayee',
      label: 'Is the agency the representative payee?',
      type: 'radio',
      codeTable: 'yes-no-na',
      visibleWhen: { field: 'ssiReceiving', equals: 'yes' },
    },
    {
      key: 'notPayeeReason',
      label: 'Reason for why the agency is not the representative payee',
      type: 'text',
      maxLength: 500,
      visibleWhen: { field: 'agencyPayee', equals: 'no' },
    },
    {
      key: 'payeeName',
      label: 'Who is the representative payee?',
      type: 'text',
      maxLength: 200,
      visibleWhen: { field: 'agencyPayee', equals: 'no' },
    },
    {
      key: 'payeeApplied',
      label: 'Has agency applied to become representative payee?',
      type: 'radio',
      codeTable: 'yes-no-na',
      visibleWhen: { field: 'ssiReceiving', equals: 'yes' },
    },
    {
      key: 'payeeAppliedOn',
      label: 'Date of application to become representative payee',
      type: 'date',
      visibleWhen: { field: 'payeeApplied', equals: 'yes' },
    },
    {
      key: 'ssiSuspended',
      label: 'Has the agency opted to suspend the SSI payment and claim IV-E?',
      type: 'radio',
      codeTable: 'yes-no-na',
      visibleWhen: { field: 'ssiReceiving', equals: 'yes' },
    },
    {
      key: 'notSuspendedReason',
      label: 'Reason for not opting to suspend the SSI payment and claim IV-E',
      type: 'textarea',
      maxLength: 2000,
      visibleWhen: { field: 'ssiSuspended', equals: 'no' },
    },
  ],
};

/** Other criteria › Supporting Document (FD 11 img22): every field is required in CJAMS. */
const SUPPORTING_DOCUMENT: SectionDefinition = {
  key: 'supporting',
  label: 'Other criteria: supporting document',
  fields: [
    {
      key: 'citizenshipVerified',
      label: 'Citizenship: How verified?',
      type: 'text',
      required: true,
      maxLength: 200,
    },
    { key: 'ageVerified', label: 'Age: How verified?', type: 'text', required: true, maxLength: 200 },
    {
      key: 'assetVerified',
      label: 'Asset Information: How verified?',
      type: 'text',
      required: true,
      maxLength: 200,
    },
    {
      key: 'ssiVerified',
      label: 'SSI/SSA Information: How verified?',
      type: 'text',
      required: true,
      maxLength: 200,
    },
    {
      key: 'financialInfo',
      label:
        'Does the IV-E case/record contain financial information citing income and resources/assets of all assistance unit members?',
      type: 'radio',
      codeTable: 'ive-financial-info',
      required: true,
    },
    { key: 'financialVerified', label: 'How Verified?', type: 'text', required: true, maxLength: 200 },
  ],
};

/**
 * The initial determination worksheet (FD 11 initial determination; increment 170 replaced v2).
 * v4 (increment 183): deprivation cells shown per factor (FD 11 "available only when …") and the
 * specified relative's address filled from the person's recorded address (editable).
 */
export const IVE_WORKSHEET_V4: FormDefinition = {
  key: 'ive.worksheet',
  version: 4,
  sections: [
    {
      key: 'legal',
      label: 'Legal: removal and judicial determination',
      fields: [
        {
          key: 'vpaType',
          label: 'Type of voluntary placement agreement (a VPA removal only)',
          type: 'select',
          codeTable: 'ive-vpa-type',
        },
        {
          key: 'ctwSubject',
          label: 'Name of subject of CTW finding',
          type: 'select',
          optionsFrom: 'ive.household',
        },
        COURT_ORDER_SIGNED,
        yesNo('placementDelay', 'Does the court order approve a delay of placement into foster care?'),
        yesNo('emergencyEfforts', 'Were reasonable efforts not necessary due to emergent circumstances?'),
        AGENCY_RESPONSIBLE,
      ],
    },
    {
      key: 'afdc',
      label: 'AFDC relatedness: citizenship, deprivation and specified relatives',
      fields: [
        yesNo('qualifiedAlien', 'Is the child a qualified alien? (a child who is not a US citizen)'),
        {
          key: 'alienStatus',
          label: 'Qualified alien status',
          type: 'select',
          codeTable: 'ive-alien-status',
          visibleWhen: { field: 'qualifiedAlien', equals: 'yes' },
        },
        {
          key: 'alienNumber',
          label: 'Alien registration number',
          type: 'text',
          maxLength: 20,
          sensitivity: 'pii',
          visibleWhen: { field: 'qualifiedAlien', equals: 'yes' },
        },
        {
          key: 'deprivation',
          label: 'Deprivation',
          type: 'grid',
          addLabel: 'Add a parent',
          columns: [
            { key: 'parent', label: 'Parent', type: 'select', optionsFrom: 'ive.parents', required: true },
            {
              key: 'deprived',
              label: 'Child deprived of parental support',
              type: 'select',
              codeTable: 'yes-no',
              required: true,
            },
            { key: 'factor', label: 'Deprivation factor', type: 'select', codeTable: 'deprivation-factor' },
            {
              key: 'absenceReason',
              label: 'Reason for absence',
              type: 'select',
              codeTable: 'deprivation-absence-reason',
              visibleWhen: { field: 'factor', equals: 'absence' },
            },
            {
              key: 'deathOn',
              label: 'Date of parent death',
              type: 'date',
              visibleWhen: { field: 'factor', equals: 'death' },
            },
            {
              key: 'incarceratedOn',
              label: 'Incarceration date',
              type: 'date',
              visibleWhen: { field: 'absenceReason', equals: 'incarceration' },
            },
          ],
        },
        {
          key: 'specifiedRelatives',
          label: 'Specified relatives',
          type: 'grid',
          addLabel: 'Add a specified relative',
          columns: [
            {
              key: 'person',
              label: 'Specified Relative Name',
              type: 'select',
              optionsFrom: 'ive.household',
              required: true,
            },
            {
              key: 'address',
              label: 'Specified Relative Physical Address',
              type: 'text',
              maxLength: 300,
              fillFrom: { column: 'person', attribute: 'address', editable: true },
            },
            {
              key: 'lastLivedWithOn',
              label: 'Date child last lived with the Specified Relative',
              type: 'date',
              required: true,
            },
          ],
        },
      ],
    },
    SSI_SSA,
    SUPPORTING_DOCUMENT,
  ],
};

/**
 * A redetermination period (FD 11 redetermination and episode end, img8, img6, img16, img46):
 * Legal (agency responsibility; at episode end the date responsibility was lost and the type of
 * court hearing), Placement (lapses in placement and care responsibility), Other criteria.
 */
export const IVE_REDETERMINATION_FORM: FormDefinition = {
  key: 'ive.redetermination',
  version: 1,
  sections: [
    {
      key: 'legal',
      label: 'Legal: judicial determination',
      fields: [
        COURT_ORDER_SIGNED,
        AGENCY_RESPONSIBLE,
        {
          key: 'lostResponsibilityOn',
          label: 'Date on which the agency lost legal responsibility',
          type: 'date',
          required: true,
          visibleWhen: { field: 'agencyResponsible', equals: 'no' },
        },
        {
          key: 'courtHearingType',
          label: 'Type of court hearing',
          type: 'select',
          codeTable: 'ive-court-hearing-type',
          visibleWhen: { field: 'agencyResponsible', equals: 'no' },
        },
      ],
    },
    {
      key: 'placement',
      label: 'Placement',
      fields: [
        yesNo('lapse', 'Have there been any lapses in Placement and Care Responsibility to IV-E Agency?', {
          required: true,
        }),
        {
          key: 'lapseType',
          label: 'Type of Lapses',
          type: 'radio',
          codeTable: 'ive-lapse-type',
          required: true,
          visibleWhen: { field: 'lapse', equals: 'yes' },
        },
        {
          key: 'lapseKind',
          label: 'Kind of Lapses',
          type: 'select',
          codeTable: 'ive-lapse-kind',
          required: true,
          visibleWhen: { field: 'lapse', equals: 'yes' },
        },
      ],
    },
    SSI_SSA,
    SUPPORTING_DOCUMENT,
  ],
};

export const IVE_WORKSHEET_FORMS = [IVE_WORKSHEET_V4, IVE_REDETERMINATION_FORM] as const;
