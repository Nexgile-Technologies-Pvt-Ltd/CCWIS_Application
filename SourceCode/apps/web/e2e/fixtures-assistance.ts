import { PERSONS } from './fixtures-cps-ir';

/** IV-E adoption and guardianship assistance (increment 171), synthetic. */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const ASSISTANCE_ROW = {
  id: '0199c000-0000-7000-8000-0000000171a1',
  caseId: '0199c000-0000-7000-8000-0000000000s3',
  caseNumber: 'SVC-26-00003',
  program: 'adoption',
  kind: 'initial',
  periodNo: 0,
  periodStart: null,
  periodEnd: null,
  status: 'in-progress',
  outcome: 'eligible-reimbursable',
  child: {
    id: PERSONS.child.id,
    name: 'Avery Testcase',
    personNumber: 'P-SYN-1',
    birthDate: PERSONS.child.birthDate,
    givenName: 'Avery',
    familyName: 'Testcase',
    county: 'SYN County',
  },
  specialist: { id: 'syn-user-0001', name: 'SYN IV-E Specialist' },
  createdAt: iso(-3),
  agency: 'SYN Agency',
  jurisdiction: 'SYN County',
  subsidyStartOn: iso(5).slice(0, 10),
};

/** Increment 183: identifying information and the inherited sections. */
const IDENTITY = {
  createdOn: iso(-3),
  agency: 'SYN Agency',
  jurisdiction: 'SYN County',
  county: 'SYN County',
  birthDate: PERSONS.child.birthDate,
  gender: 'female',
  caseNumber: 'SVC-26-00003',
  adoptiveParents: [{ name: 'Robin Testadopt', personNumber: 'P-SYN-9' }],
  adoptiveProvider: { name: 'SYN Adoptive Home', providerId: 'SYN-PRV-1' },
  guardian: null,
  decreeOn: iso(-1).slice(0, 10),
  fosterCare: { removedOn: iso(-400).slice(0, 10), status: 'approved', outcome: 'eligible-reimbursable' },
};

export const ASSISTANCE_VIEW = {
  ...ASSISTANCE_ROW,
  version: 3,
  statusLabel: 'In progress',
  formKey: 'ive.adoption-worksheet',
  inherited: { finalizedOn: iso(-1).slice(0, 10), tprBoth: 'yes' },
  aca: { agreementSignOn: iso(-20).slice(0, 10), inCare60: 'no' },
  acaStatus: 'applicable',
  worksheet: { parent1SignedOn: iso(-10).slice(0, 10) },
  components: [
    {
      key: 'agreement',
      label: 'Section A.1 Adoption assistance agreement',
      result: 'pass',
      reason: 'Signed before finalization',
      messages: [
        { criterion: 'agreement', label: 'Agreement', result: 'pass', reason: 'Signed before finalization' },
      ],
    },
  ],
  ruleRefs: ['ive.adoption-outcome@v1'],
  outcomeBasis: { rule: 'all-met', citation: '42 U.S.C. 673(a)(2), (c)' },
  determinedAt: iso(-1),
  narrative: null,
  decisionNote: null,
  caseworkerSignedOn: iso(-20).slice(0, 10),
  identity: IDENTITY,
  caseworker: { name: 'SYN Case Worker', signedOn: iso(-20).slice(0, 10), signature: null },
  resubmission: { name: 'SYN Case Worker', signedOn: iso(-15).slice(0, 10), signature: null },
  sectionB4: {
    approved: true,
    removalCourtOrderOn: iso(-400).slice(0, 10),
    vpaRemovalOn: null,
    removedFromRelative: 'yes',
    deprived: 'yes',
    incomeAndResources: 'yes',
    afdcMet: 'yes',
    incomeAndAssetsMet: 'yes',
  },
  sectionC: { acaDate: iso(-15).slice(0, 10), acaStatus: 'applicable', decreeOn: iso(-1).slice(0, 10) },
  extendedDetails: null,
  specialistSignature: null,
  specialistSignedOn: null,
  supervisorSignature: null,
  supervisorSignedOn: null,
  checks: [
    {
      key: 'determined',
      label: 'Eligibility determined from current facts',
      met: true,
      detail: 'eligible-reimbursable',
    },
  ],
  isSpecialist: true,
  canAssign: false,
  canReview: false,
};

export const ACA_FORM = {
  version: 1,
  definition: {
    key: 'ive.aca',
    version: 1,
    sections: [
      {
        key: 'status',
        label: 'A. Child Status Information',
        fields: [
          {
            key: 'agreementSignOn',
            label: 'Federal Fiscal Year Adoption Assistance Agreement Sign Date',
            type: 'date',
            required: true,
          },
          {
            key: 'inCare60',
            label: 'Has the child been in care 60 months or more?',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
        ],
      },
    ],
  },
};

export const ADOPTION_WORKSHEET_FORM = {
  version: 1,
  definition: {
    key: 'ive.adoption-worksheet',
    version: 1,
    sections: [
      {
        key: 'agreement',
        label: 'Section A. 1. Adoption Assistance Agreement',
        fields: [
          { key: 'finalizedOn', label: 'Date of Adoption Finalization', type: 'date' },
          {
            key: 'parent1SignedOn',
            label: 'Date of signature of parent 1 on Adoption Agreement',
            type: 'date',
          },
          { key: 'tprBoth', label: '2c. TPR Granted To Both Parent', type: 'radio', codeTable: 'yes-no' },
        ],
      },
    ],
  },
};

/** Increment 183: an 18–21 redetermination with its detail lists (FD 12 img15). */
export const REDETERMINATION_VIEW = {
  ...ASSISTANCE_VIEW,
  id: '0199c000-0000-7000-8000-0000000171a2',
  kind: 'redetermination',
  periodNo: 1,
  periodStart: iso(-30).slice(0, 10),
  periodEnd: iso(335).slice(0, 10),
  formKey: 'ive.assistance-redetermination',
  aca: null,
  sectionB4: null,
  sectionC: null,
  extendedDetails: {
    disability: [],
    education: [
      {
        name: 'SYN Community College',
        type: 'post-secondary',
        fromOn: iso(-60).slice(0, 10),
        toOn: null,
        hours: null,
        condition: 'post-secondary',
      },
    ],
    employment: [
      {
        name: 'SYN Employer',
        type: 'wages',
        fromOn: iso(-90).slice(0, 10),
        toOn: null,
        hours: 90,
        condition: 'employed-80',
      },
    ],
    barrier: [],
  },
};

export const REDETERMINATION_FORM = {
  version: 1,
  definition: {
    key: 'ive.assistance-redetermination',
    version: 1,
    sections: [
      {
        key: 'client',
        label: 'Client Information',
        fields: [
          {
            key: 'disabilityDocumented',
            label: 'Is Documented Physical and Mental Disability',
            type: 'radio',
            codeTable: 'yes-no',
          },
        ],
      },
    ],
  },
};

/** Increment 183: the case worker's send page context. */
export const ACA_CONTEXT = {
  child: { name: 'Avery Testcase', personNumber: 'P-SYN-1', birthDate: PERSONS.child.birthDate },
  caseworkerName: 'SYN Case Worker',
  ageTable: [
    { from: '2017-10-01', to: '2017-12-31', minAge: 0 },
    { from: '2018-01-01', to: '2024-06-30', minAge: 2 },
    { from: '2024-07-01', to: '2999-12-31', minAge: 0 },
  ],
  tprOn: iso(-50).slice(0, 10),
  prior: null,
};
