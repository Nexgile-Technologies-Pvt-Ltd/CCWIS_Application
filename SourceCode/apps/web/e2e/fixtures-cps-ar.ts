import { CASE } from './fixtures-cps-ir';

/** The same household on the alternative-response pathway (CPS-AR, increment 2). */
export const AR_CASE = {
  ...CASE,
  id: '0199c000-0000-7000-8000-0000000000c2',
  caseNumber: 'CPS-26-00002',
  caseLabel: 'Family assessment',
  statusLabel: 'Family assessment open',
  pathway: 'ar',
  sections: { findings: false, summary: true, appeal: false },
  stages: [
    { key: 'assigned', label: 'Assigned, not yet accepted', terminal: false },
    { key: 'open', label: 'Family assessment open', terminal: false },
    { key: 'completion-requested', label: 'Completion requested', terminal: false },
    { key: 'completed', label: 'Completed (no finding)', terminal: true },
    { key: 'cancelled', label: 'Cancelled (intake overridden)', terminal: true },
  ],
  summary: {
    formKey: 'cps-ar.summary',
    label: 'AR summary',
    answers: {
      explanations: 'SYN parent explained a missed pay cheque; children confirm.',
      referralReason: 'SYN neglect, low risk.',
      participants: 'SYN parent and both children.',
      servicesNeeded: true,
      servicesDetail: 'SYN referral to a food bank.',
    },
  },
  prerequisites: [
    {
      key: 'face-to-face-done',
      label: 'Face-to-face contact with every alleged victim',
      met: true,
      detail: '1 of 1 seen',
    },
    {
      key: 'household-assessments-approved',
      label:
        'Approved safety assessment for each alleged victim and child in the household, and an approved risk assessment',
      met: false,
      detail: 'Safety 1 of 2; risk approved',
    },
    { key: 'ar-summary-recorded', label: 'AR summary recorded', met: true, detail: 'Recorded' },
  ],
};

export const AR_SUMMARY_FORM = {
  definition: {
    key: 'cps-ar.summary',
    version: 1,
    sections: [
      {
        key: 'narrative',
        label: 'What the family and others said',
        fields: [
          {
            key: 'explanations',
            label: 'Explanations from everyone involved',
            type: 'textarea',
            required: true,
          },
        ],
      },
      {
        key: 'summary',
        label: 'Summary',
        fields: [
          {
            key: 'referralReason',
            label: 'Why the report was referred to AR',
            type: 'textarea',
            required: true,
          },
          { key: 'participants', label: 'Who took part in the assessment', type: 'textarea', required: true },
        ],
      },
      {
        key: 'services',
        label: 'Services',
        fields: [
          { key: 'servicesNeeded', label: 'Family needs supportive services', type: 'checkbox' },
          {
            key: 'servicesDetail',
            label: 'Services recommended or provided',
            type: 'textarea',
            required: true,
          },
        ],
      },
    ],
  },
  version: 1,
};

/** A risk-of-harm-only report on the non-CPS pathway (increment 3): a service case, no finding. */
export const ROH_CASE = {
  ...CASE,
  id: '0199c000-0000-7000-8000-0000000000c3',
  caseNumber: 'CPS-26-00003',
  caseLabel: 'Risk of harm service case',
  statusLabel: 'Service case open',
  pathway: 'roh',
  sections: { findings: false, summary: true, appeal: false },
  stages: [
    { key: 'assigned', label: 'Assigned, not yet accepted', terminal: false },
    { key: 'open', label: 'Service case open', terminal: false },
    { key: 'completion-requested', label: 'Closure requested', terminal: false },
    { key: 'completed', label: 'Closed', terminal: true },
    { key: 'cancelled', label: 'Cancelled (intake overridden)', terminal: true },
  ],
  summary: { formKey: 'cps-roh.closure', label: 'Closure checklist', answers: null },
  timers: [],
  prerequisites: [
    { key: 'summary-recorded', label: 'Closure checklist recorded', met: false, detail: 'Missing' },
    {
      key: 'assessments-decided',
      label: 'At least one approved assessment, and none waiting for the supervisor',
      met: true,
      detail: '1 approved; 0 waiting',
    },
  ],
};

export const ROH_CLOSURE_FORM = {
  definition: {
    key: 'cps-roh.closure',
    version: 1,
    sections: [
      {
        key: 'conditions',
        label: 'Risk conditions',
        fields: [
          { key: 'riskResolved', label: 'The risk conditions are resolved', type: 'checkbox' },
          { key: 'conditionsSummary', label: 'How the risk was reduced', type: 'textarea', required: true },
        ],
      },
    ],
  },
  version: 1,
};

/** Closed investigations past their retention date (increment 6): one due, one held by a later report. */
export const RETENTION_DUE = {
  ...CASE,
  id: '0199c000-0000-7000-8000-0000000000c4',
  caseNumber: 'CPS-26-00004',
  status: 'completed',
  statusLabel: 'Completed',
  disposition: 'ruled-out',
  expungementEligibleOn: '2026-09-01',
  retention: { state: 'due' as const, eligibleOn: '2026-09-01', heldBy: null },
  prerequisites: [],
  timers: [],
  availableActions: [],
};

export const RETENTION_HELD = {
  ...RETENTION_DUE,
  id: '0199c000-0000-7000-8000-0000000000c5',
  caseNumber: 'CPS-26-00005',
  retention: {
    state: 'held' as const,
    eligibleOn: '2026-09-01',
    heldBy: { id: '0199c000-0000-7000-8000-0000000000r9', reportNumber: 'IR-26-00009' },
  },
};
