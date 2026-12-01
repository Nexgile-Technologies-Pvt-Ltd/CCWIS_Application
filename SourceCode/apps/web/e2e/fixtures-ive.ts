import { PERSONS } from './fixtures-cps-ir';

/** Title IV-E determinations (increment 13; CJAMS structure increment 170), synthetic. */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export const IVE_ROW = {
  id: '0199c000-0000-7000-8000-0000000000i1',
  caseId: '0199c000-0000-7000-8000-0000000000s3',
  caseNumber: 'SVC-26-00003',
  type: 'foster-care',
  periodNo: 0,
  periodStart: null,
  periodEnd: null,
  status: 'in-progress',
  outcome: 'eligible-reimbursable',
  child: { id: PERSONS.child.id, name: 'Avery Testcase', birthDate: PERSONS.child.birthDate },
  specialist: { id: 'syn-user-0001', name: 'SYN IV-E Specialist' },
  createdAt: iso(-5),
};

const component = (key: string, label: string, reason: string, result = 'pass') => ({
  key,
  label,
  result,
  reason,
  messages: [{ criterion: key, label, result, reason }],
});

const PARENT = '0199c000-0000-7000-8000-0000000000p2';
const INHERITED = {
  legal: {
    removedOn: iso(-5).slice(0, 10),
    manner: 'court-ordered',
    safeHaven: false,
    exitOn: null,
    addressAfterRemoval: '1 SYN Street, Synthetic City',
    removedFrom: [
      { personId: PARENT, name: 'Morgan Testcase', personNumber: 'P-SYN-2', relationship: 'parent' },
    ],
  },
  orders: [
    {
      orderedOn: iso(-4).slice(0, 10),
      type: 'shelter-care',
      contraryToWelfare: true,
      reasonableEffortsPrevent: true,
      reasonableEffortsPermanency: null,
      bestInterest: null,
      permanencyGoal: null,
      hearingOn: iso(-4).slice(0, 10),
      judge: 'SYN Judge',
      nextHearingOn: iso(20).slice(0, 10),
    },
  ],
  child: {
    name: 'Avery Testcase',
    personNumber: 'P-SYN-1',
    birthDate: PERSONS.child.birthDate,
    age: 2,
    usCitizen: 'yes',
    safeHaven: false,
  },
  placements: [
    {
      provider: 'SYN Foster Home',
      setting: 'foster-family-relative',
      status: 'approved',
      startOn: iso(-5).slice(0, 10),
      endOn: null,
      reimbursable: true,
    },
  ],
  placementResult: 'licensed',
  people: {
    'ive.household': [{ key: PARENT, label: 'Morgan Testcase (P-SYN-2) – parent', address: null }],
    'ive.parents': [{ key: PARENT, label: 'Morgan Testcase (P-SYN-2)' }],
  },
};

export const IVE_VIEW = {
  ...IVE_ROW,
  version: 4,
  statusLabel: 'In progress',
  removal: {
    removedAt: iso(-5),
    manner: 'court-ordered',
    status: 'in-care',
    currentPlacement: { providerId: 'p1', setting: 'foster-family-relative', startAt: iso(-5) },
  },
  orders: INHERITED.orders,
  worksheet: {
    agencyResponsible: 'yes',
    ctwSubject: PARENT,
    deprivation: [{ parent: PARENT, deprived: 'yes', factor: 'absence', absenceReason: 'desertion' }],
  },
  components: [
    component('placement', 'Placement', 'Licensed provider'),
    component('demographics', 'Demographics', 'US citizen (person profile)'),
    component('court-order', 'Court order', 'Contrary to the welfare in the first ruling'),
    component('removal-type', 'Removal type', 'Court-ordered removal'),
    component('removal-home', 'Removal home', 'The subject of the CTW finding is a specified relative'),
    component('income-summary', 'Income summary', 'Countable income $410.00 within the need standard'),
    component('assets', 'Assets', 'Assets $0.00 within the asset allowance $10,000.00'),
    component('deprivation', 'Deprivation', 'Deprivation criteria met for 1 parent: absence'),
  ],
  ruleRefs: ['ive.parameters@v2', 'ive.afdc-need-standard@v2', 'ive.foster-care-outcome@v2'],
  outcomeBasis: { rule: 'all-met', citation: '42 U.S.C. 672(a), (b)' },
  determinedAt: iso(-1),
  narrative: null,
  decisionNote: null,
  vpaSignedOn: null,
  extensionCondition: null,
  voluntaryFrom: 'removal',
  extensionAge: 18,
  checks: [
    {
      key: 'determined',
      label: 'Eligibility determined from current facts',
      met: true,
      detail: 'eligible-reimbursable',
    },
    {
      key: 'narrative-recorded',
      label: 'Narrative for the IV-E supervisor',
      met: false,
      detail: 'Write the narrative',
    },
  ],
  isSpecialist: true,
  canAssign: false,
  canReview: false,
  formKey: 'ive.worksheet',
  inherited: INHERITED,
  periods: [
    {
      id: IVE_ROW.id,
      periodNo: 0,
      period: 'Initial',
      periodStart: null,
      periodEnd: null,
      status: 'in-progress',
      outcome: 'eligible-reimbursable',
      determinedAt: iso(-1),
    },
  ],
  specialistSignature: null,
  specialistSignedOn: null,
  supervisorSignature: null,
  supervisorSignedOn: null,
  timers: [
    {
      key: 'ive-initial-determination',
      label: 'IV-E initial determination · Avery Testcase',
      dueAt: iso(55),
      status: 'open',
      overdue: false,
    },
  ],
};

/** A small copy of the product-default worksheet v3 (packages/model ive-worksheet.ts). */
export const IVE_WORKSHEET_FORM = {
  version: 3,
  definition: {
    key: 'ive.worksheet',
    version: 3,
    sections: [
      {
        key: 'legal',
        label: 'Legal: removal and judicial determination',
        fields: [
          {
            key: 'ctwSubject',
            label: 'Name of subject of CTW finding',
            type: 'select',
            optionsFrom: 'ive.household',
          },
          {
            key: 'agencyResponsible',
            label: 'Is IV-E agency responsible for placement and care?',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
        ],
      },
      {
        key: 'afdc',
        label: 'AFDC relatedness: citizenship, deprivation and specified relatives',
        fields: [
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
              },
              { key: 'deathOn', label: 'Date of parent death', type: 'date' },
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
                key: 'lastLivedWithOn',
                label: 'Date child last lived with the Specified Relative',
                type: 'date',
                required: true,
              },
            ],
          },
        ],
      },
      {
        key: 'supporting',
        label: 'Other criteria: supporting document',
        fields: [
          { key: 'citizenshipVerified', label: 'Citizenship: How verified?', type: 'text', required: true },
          {
            key: 'financialInfo',
            label:
              'Does the IV-E case/record contain financial information citing income and resources/assets of all assistance unit members?',
            type: 'radio',
            codeTable: 'ive-financial-info',
            required: true,
          },
        ],
      },
    ],
  },
};

/** A small copy of the redetermination worksheet (packages/model ive-worksheet.ts). */
export const IVE_REDETERMINATION_FORM = {
  version: 1,
  definition: {
    key: 'ive.redetermination',
    version: 1,
    sections: [
      {
        key: 'legal',
        label: 'Legal: judicial determination',
        fields: [
          {
            key: 'agencyResponsible',
            label: 'Is IV-E agency responsible for placement and care?',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
        ],
      },
      {
        key: 'placement',
        label: 'Placement',
        fields: [
          {
            key: 'lapse',
            label: 'Have there been any lapses in Placement and Care Responsibility to IV-E Agency?',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
          {
            key: 'lapseType',
            label: 'Type of Lapses',
            type: 'radio',
            codeTable: 'ive-lapse-type',
            required: true,
            visibleWhen: { field: 'lapse', equals: 'yes' },
          },
        ],
      },
    ],
  },
};

export const IVE_CODES: Record<string, { key: string; label: string }[]> = {
  'ive-extension-condition': [
    { key: 'employment', label: 'Employed at least 80 hours a month' },
    { key: 'post-secondary', label: 'Enrolled in post-secondary or vocational education' },
  ],
  'ive-outcome': [{ key: 'eligible-reimbursable', label: 'Eligible, reimbursable' }],
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'deprivation-factor': [{ key: 'absence', label: 'Continued absence of a parent' }],
  'deprivation-absence-reason': [{ key: 'desertion', label: 'Desertion' }],
  'ive-financial-info': [{ key: 'yes', label: 'Yes' }],
  'ive-lapse-type': [{ key: 'permanent', label: 'Permanent' }],
  'ive-income-verification': [{ key: 'client-reported', label: 'Client reported' }],
  'ive-asset-type': [{ key: 'cash', label: 'Cash' }],
};

/** Increment 78 (Q15-2): a redetermination of a youth of 19 in an agency that extends care to 21. */
export const IVE_EXTENDED_VIEW = {
  ...IVE_VIEW,
  id: '0199c000-0000-7000-8000-0000000078i1',
  // Increment 191: the question is asked only for a youth 18 by the end of the period.
  child: { ...IVE_ROW.child, birthDate: iso(-19 * 366).slice(0, 10) },
  periodNo: 1,
  periodStart: iso(-10).slice(0, 10),
  periodEnd: iso(300).slice(0, 10),
  outcome: 'incomplete',
  extensionAge: 21,
  formKey: 'ive.redetermination',
  periods: [
    { ...IVE_VIEW.periods[0]!, status: 'approved' },
    {
      id: '0199c000-0000-7000-8000-0000000078i1',
      periodNo: 1,
      period: 'Redetermination',
      periodStart: iso(-10).slice(0, 10),
      periodEnd: iso(300).slice(0, 10),
      status: 'in-progress',
      outcome: 'incomplete',
      determinedAt: null,
    },
  ],
  components: [
    {
      key: 'demographics',
      label: 'Demographics',
      result: 'missing',
      reason: 'Record the condition the youth meets (42 U.S.C. 675(8)(B)(iv))',
      messages: [
        {
          criterion: 'extended',
          label: '18–21 criteria',
          result: 'missing',
          reason: 'Age 19: extended foster care to 21',
        },
      ],
    },
  ],
};

/** Increment 170: a determination sent for approval, read by the IV-E supervisor who signs it. */
export const IVE_REVIEW_VIEW = {
  ...IVE_VIEW,
  id: '0199c000-0000-7000-8000-0000000170i1',
  status: 'submitted',
  statusLabel: 'Waiting for the IV-E supervisor',
  narrative: 'SYN: all criteria passed; licensed foster home.',
  isSpecialist: false,
  canReview: true,
  specialistSignature: SIGNATURE,
  specialistSignedOn: iso(-1).slice(0, 10),
};
