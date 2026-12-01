import { SERVICE_CASE_OPEN } from './fixtures-casework';

/** A substance-exposed newborn case with a draft Plan of Safe Care (increment 17), synthetic. */
export const SEN_CASE = {
  ...SERVICE_CASE_OPEN,
  id: '0199c000-0000-7000-8000-0000000000n1',
  caseNumber: 'SVC-26-00009',
  caseLabel: 'Substance-exposed newborn case',
  programArea: 'child-protection',
  subProgramArea: 'sen',
  safeCarePlan: true,
  timers: [],
};

const child = SERVICE_CASE_OPEN.members[0]!.personId;

export const SAFE_CARE_PLANS = [
  {
    id: '0199c000-0000-7000-8000-0000000000n2',
    childPersonId: child,
    versionNo: 1,
    status: 'draft',
    decisionNote: null,
    pads: { useInPastYear: true, inTreatment: false, result: 'refer-assessment' },
    plan: null,
    checks: [
      { key: 'pads-recorded', label: 'Caregiver substance use screening recorded', met: true, detail: 'Recorded' },
      { key: 'plan-recorded', label: 'Plan of Safe Care completed', met: false, detail: 'Missing' },
    ],
  },
];

export const PADS_FORM = {
  definition: {
    key: 'casework.pads',
    version: 1,
    sections: [
      {
        key: 'pads',
        label: 'Caregiver substance use screening',
        fields: [
          {
            key: 'useInPastYear',
            label: 'The caregiver used alcohol or drugs in the past year',
            type: 'checkbox',
          },
          { key: 'inTreatment', label: 'The caregiver is in treatment now', type: 'checkbox' },
          {
            key: 'result',
            label: 'Screening result',
            type: 'select',
            required: true,
            codeTable: 'pads-result',
          },
          { key: 'note', label: 'What the caregiver said', type: 'textarea' },
        ],
      },
    ],
  },
  version: 1,
};

/** Increment 174: the CJAMS Plan of Safe Care, condensed to the parts the screens test. */
export const POSC_FORM = {
  definition: {
    key: 'casework.plan-of-safe-care',
    version: 3,
    sections: [
      {
        key: 'instructions',
        label: 'Plan of Safe Care',
        fields: [{ key: 'planDate', label: 'Date', type: 'date', readOnly: true, prefill: 'today' }],
      },
      {
        key: 'section-1',
        label: 'Section I: Local agency worker and newborn',
        fields: [
          {
            key: 'workerName',
            label: "Local agency worker's name",
            type: 'text',
            readOnly: true,
            prefill: 'posc.workerName',
          },
          // Increment 183 (SEN-30): the e-mail from the user directory.
          { key: 'workerEmail', label: 'Email', type: 'text', prefill: 'posc.workerEmail' },
          {
            key: 'newborns',
            label: 'Newborns',
            type: 'grid',
            prefillRows: 'posc.newborns',
            columns: [
              { key: 'name', label: 'Newborn full name', type: 'text', readOnly: true },
              { key: 'address', label: 'Address', type: 'text' },
            ],
          },
        ],
      },
      {
        key: 'section-3',
        label: 'Section III: Family members and newborn health needs',
        fields: [
          {
            key: 'familyMembers',
            label: 'Family members and clients',
            type: 'grid',
            addLabel: 'Add New Member',
            columns: [
              {
                key: 'member',
                label: 'Select Family Member / Client',
                type: 'select',
                required: true,
                optionsFrom: 'case.persons',
              },
              {
                key: 'healthNeeds',
                label: 'Newborn Health Needs and Referrals',
                type: 'text',
                required: true,
              },
            ],
          },
        ],
      },
      {
        key: 'section-5',
        label: 'Section V: Summary',
        fields: [
          {
            key: 'summaryText',
            label: 'Summary',
            type: 'guidance',
            text: 'The details entered in Sections I to IV, the plan the family and the team agree to:',
            summaryOf: ['section-1', 'section-2', 'section-3', 'section-4'],
          },
        ],
      },
      {
        key: 'section-8',
        label: 'Section VIII: Service status decision',
        fields: [
          {
            key: 'serviceStatusDecision',
            label: 'Service Status Decision',
            type: 'select',
            required: true,
            codeTable: 'posc-service-status',
          },
          {
            key: 'workerSignature',
            label: 'Local agency worker signature',
            type: 'signature',
            required: true,
          },
        ],
      },
    ],
  },
  version: 3,
};

/** A plan started on workflow v2 (no PADS inside the plan) and the case's Section I values. */
export const SAFE_CARE_PLAN_V2 = {
  ...SAFE_CARE_PLANS[0]!,
  id: '0199c000-0000-7000-8000-0000000000n3',
  pads: null,
  checks: [{ key: 'plan-recorded', label: 'Plan of Safe Care completed', met: false, detail: 'Missing' }],
};
export const SAFE_CARE_CONTEXT = {
  values: {
    today: '2026-11-01',
    'posc.workerName': 'SYN Case Worker',
    'posc.workerUnit': 'SYN Unit',
    'posc.workerEmail': 'syn-case-worker@example.test',
  },
  rows: {
    'posc.newborns': [{ name: 'SYN Newborn', birthDate: '2026-10-28', address: '1 SYN Lane, Synville' }],
  },
};

export const SEN_CODES: Record<string, { key: string; label: string }[]> = {
  'pads-result': [
    { key: 'no-indication', label: 'No indication of a substance use problem' },
    { key: 'refer-assessment', label: 'Refer for a full substance use assessment' },
  ],
  'posc-service-status': [{ key: 'syn-service-status-a', label: 'SYN service status A (placeholder)' }],
  'sen-treatment': [
    { key: 'referred', label: 'Referred' },
    { key: 'engaged', label: 'Engaged in treatment' },
  ],
};

/** Increment 174: the Section I values for the cases whose Plan of Safe Care tab the screens open. */
export const SAFE_CARE_MOCKS = Object.fromEntries(
  [SEN_CASE.id, SERVICE_CASE_OPEN.id].map((id) => [
    `/casework/cases/${id}/safe-care-context`,
    SAFE_CARE_CONTEXT,
  ]),
);
