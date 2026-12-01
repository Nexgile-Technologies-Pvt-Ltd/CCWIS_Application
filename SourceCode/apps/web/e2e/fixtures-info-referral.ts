import { REPORT_DRAFT } from './fixtures-cps-ir';

/**
 * An information-and-referral intake (increment 4; increment 173, CJAMS TC_I&R_01): no allegations,
 * no screening; the Requester Details, the I&R checkboxes, Action taken and Agency type; the Status
 * "Recommended to Close I&R" set and greyed.
 */
export const IR_REQUEST_DRAFT = {
  ...REPORT_DRAFT,
  id: '0199c000-0000-7000-8000-0000000000r3',
  reportNumber: 'IR-26-00003',
  purpose: 'information-referral',
  workflowKey: 'info-referral.report',
  intake: {
    purposeLabel: 'Information and referral',
    opensCase: false,
    screens: false,
    caseKind: '',
    detailsLabel: 'Information and referral',
  },
  details: {
    formKey: 'info-referral.details',
    answers: { irTypes: ['food', 'housing'], actionTaken: 'referral-made-to-another-agency' },
  },
  reporterDetails: { givenName: 'SYN', familyName: 'Requester', postalCode: '00000' },
  narrative: 'SYN caller asked where to find help with rent.',
  // Increment 148: a narrative saved before the rich-text editor; the purpose's fields and grid row.
  narrativeHtml: null,
  purposeFields: {
    anonymousReporter: false,
    historyClearanceRequired: true,
    reporterBlock: 'requester',
    workerStatusTable: 'ir-worker-status',
    workerStatusFixed: true,
    recommendationTable: 'intake-recommendation',
    recommendationFixed: false,
    complaintType: '',
  },
  decisionRows: [{ subType: 'information-referral', codeTable: 'intake-purpose', recommendation: null }],
  participants: [],
  allegations: [],
  screening: null,
  submitChecks: [
    { key: 'narrative-recorded', label: 'What the caller described', met: true, detail: 'Recorded' },
    {
      key: 'requester-recorded',
      label: "Requester's zip code (unless the requester refuses to share it)",
      met: true,
      detail: 'Recorded',
    },
    {
      key: 'history-clearance-recorded',
      label: 'History Clearance Information',
      met: true,
      detail: 'Recorded',
    },
    { key: 'delay-reason-when-late', label: 'Reason for late submission', met: true, detail: 'Not needed' },
  ],
};

export const IR_REQUEST_PENDING = {
  ...IR_REQUEST_DRAFT,
  id: '0199c000-0000-7000-8000-0000000000r4',
  reportNumber: 'IR-26-00004',
  status: 'pending-approval',
  statusLabel: 'Waiting for the supervisor',
  workerStatus: 'recommended-close-ir',
  recommendedPathway: null,
  recommendedResponseHours: null,
  screeningRuleRef: null,
  submitChecks: [],
  availableActions: ['screen-in', 'screen-out', 'return'],
  timers: [],
};

export const IR_DETAILS_FORM = {
  definition: {
    key: 'info-referral.details',
    version: 2,
    sections: [
      {
        key: 'request',
        label: 'Information and referral',
        fields: [{ key: 'irTypes', label: 'I&R', type: 'multiselect', codeTable: 'ir-checkbox' }],
      },
      {
        key: 'action',
        label: 'Action taken',
        fields: [
          { key: 'actionTaken', label: 'Action taken', type: 'select', codeTable: 'ir-action-taken' },
          { key: 'agencyType', label: 'Agency type', type: 'select', codeTable: 'ir-agency-type' },
        ],
      },
    ],
  },
  version: 2,
};

/**
 * A request of assistance from another jurisdiction (increment 5; increment 173, CJAMS ROA CPS
 * suites): not screened; the ROA CPS tab; the Decision tab's fixed values.
 */
export const ROA_DRAFT = {
  ...REPORT_DRAFT,
  id: '0199c000-0000-7000-8000-0000000000r5',
  reportNumber: 'IR-26-00005',
  purpose: 'roa-cps',
  sdm: null,
  workflowKey: 'roa-cps.report',
  intake: {
    purposeLabel: 'Request of assistance (CPS)',
    opensCase: false,
    screens: false,
    caseKind: '',
    detailsLabel: 'ROA CPS',
    decisionActions: ['screen-in', 'return'],
    decisionLabels: { 'screen-in': 'Recommended to close ROA CPS', return: 'Return to Worker' },
  },
  details: {
    formKey: 'roa-cps.details',
    answers: { serviceType: 'home-study', sourceType: 'in-state', cpsId: 'SYN-CPS-0001' },
  },
  detailsContext: { 'roa.homeState': 'SYN State' },
  purposeFields: {
    anonymousReporter: false,
    historyClearanceRequired: true,
    reporterBlock: 'reporter',
    workerStatusTable: 'roa-worker-status',
    workerStatusFixed: true,
    recommendationTable: 'roa-recommendation',
    recommendationFixed: true,
    complaintType: 'roa-cps',
  },
  decisionRows: [{ subType: 'roa-cps', codeTable: 'intake-complaint-type', recommendation: null }],
  allegations: [],
  screening: null,
  submitChecks: [
    { key: 'narrative-recorded', label: 'What the caller described', met: true, detail: 'Recorded' },
    { key: 'details-recorded', label: 'Request details recorded', met: true, detail: 'Recorded' },
  ],
};

export const ROA_PENDING = {
  ...ROA_DRAFT,
  id: '0199c000-0000-7000-8000-0000000000r6',
  reportNumber: 'IR-26-00006',
  status: 'pending-approval',
  statusLabel: 'Waiting for the supervisor',
  workerStatus: 'request-close-roa',
  decisionRows: [{ subType: 'roa-cps', codeTable: 'intake-complaint-type', recommendation: 'progress-roa' }],
  recommendedPathway: null,
  recommendedResponseHours: null,
  screeningRuleRef: null,
  submitChecks: [],
  availableActions: ['screen-in', 'return'],
  timers: [],
};

export const ROA_DETAILS_FORM = {
  definition: {
    key: 'roa-cps.details',
    version: 2,
    sections: [
      {
        key: 'roa',
        label: 'ROA CPS details',
        fields: [
          {
            key: 'serviceType',
            label: 'Type of service requested',
            type: 'select',
            required: true,
            codeTable: 'service-type-requested',
          },
          {
            key: 'suggestedResource',
            label: 'Suggested type of resources',
            type: 'select',
            codeTable: 'suggested-resource-type',
          },
          {
            key: 'sourceType',
            label: 'In State / Out of State',
            type: 'radio',
            required: true,
            codeTable: 'roa-source-type',
          },
          {
            key: 'jurisdiction',
            label: 'Jurisdiction of investigation',
            type: 'text',
            visibleWhen: { field: 'sourceType', equals: 'in-state' },
          },
          {
            key: 'cpsId',
            label: 'CPS ID',
            type: 'text',
            required: true,
            visibleWhen: { field: 'sourceType', equals: 'in-state' },
          },
          {
            key: 'roaStateHome',
            label: 'ROA state',
            type: 'text',
            readOnly: true,
            prefill: 'roa.homeState',
            visibleWhen: { field: 'sourceType', equals: 'in-state' },
          },
        ],
      },
    ],
  },
  version: 2,
};

/** Code values for the intake purposes beyond CPS (I&R, ROA). */
export const PURPOSE_CODES: Record<string, { key: string; label: string }[]> = {
  'intake-purpose': [
    { key: 'cps', label: 'Child protective services (report of abuse, neglect or risk of harm)' },
    { key: 'information-referral', label: 'Information and referral' },
  ],
  'ir-checkbox': [
    { key: 'food', label: 'Food' },
    { key: 'housing', label: 'Housing' },
    { key: 'rental-assistance', label: 'Rental Assistance' },
  ],
  'ir-action-taken': [{ key: 'referral-made-to-another-agency', label: 'Referral made to another agency' }],
  'ir-agency-type': [{ key: 'transportation-assistance', label: 'Transportation Assistance' }],
  'ir-worker-status': [{ key: 'recommended-close-ir', label: 'Recommended to Close I&R' }],
  'roa-worker-status': [{ key: 'request-close-roa', label: 'Request to close ROA CPS' }],
  'roa-recommendation': [{ key: 'progress-roa', label: 'Progress ROA' }],
  'intake-complaint-type': [{ key: 'roa-cps', label: 'ROA-CPS' }],
  'service-type-requested': [
    { key: 'home-study', label: 'Home Study' },
    { key: 'legal', label: 'Legal' },
  ],
  'suggested-resource-type': [{ key: 'family-preservation', label: 'Family Preservation' }],
  'roa-source-type': [
    { key: 'in-state', label: 'In State' },
    { key: 'out-of-state', label: 'Out of State' },
  ],
};
