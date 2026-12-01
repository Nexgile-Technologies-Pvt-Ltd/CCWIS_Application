/** Increment 85: a shortened SDM screening form and its code tables (synthetic fixtures). */
export const SDM_FORM = {
  definition: {
    key: 'cps-ir.sdm-screening',
    version: 1,
    sections: [
      {
        // Increment 144 (CJAMS section 1): the alleged victims and maltreators on the tool.
        key: 'alleged-persons',
        label: 'Alleged victims and maltreators',
        fields: [
          { key: 'allegedVictims', label: 'Alleged victim(s)', type: 'multiselect' },
          { key: 'allegedMaltreators', label: 'Alleged maltreator(s)', type: 'multiselect' },
        ],
      },
      {
        key: 'indicators',
        label: 'Mandatory questions',
        fields: [
          {
            key: 'providerInvolved',
            label: 'Provider-involved maltreatment',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
          {
            key: 'providerSetting',
            label: 'Placement setting',
            type: 'select',
            codeTable: 'provider-setting',
            required: true,
            visibleWhen: { field: 'providerInvolved', equals: 'yes' },
          },
          {
            key: 'childFatality',
            label: 'Child fatality or near fatality',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
          {
            key: 'traffickingConcern',
            label: 'Concern for trafficking',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
        ],
      },
      {
        key: 'physical-abuse',
        label: 'Physical abuse',
        fields: [
          { key: 'pa-non-accidental-injury', label: 'Non-accidental physical injury', type: 'checkbox' },
          { key: 'pa-suspicious-injury', label: 'Injury that appears suspicious', type: 'checkbox' },
        ],
      },
      {
        key: 'general-neglect',
        label: 'General neglect',
        fields: [{ key: 'gn-supervision', label: 'Inadequate supervision', type: 'checkbox' }],
      },
      {
        key: 'sexual-abuse',
        label: 'Sexual abuse',
        fields: [{ key: 'sa-molestation', label: 'Sexual molestation', type: 'checkbox' }],
      },
      {
        key: 'override-choice',
        label: 'Overrides',
        fields: [
          { key: 'overrideChoice', label: 'Override', type: 'radio', codeTable: 'sdm-override-choice' },
        ],
      },
      {
        key: 'screen-out-override',
        label: 'Screen-out override',
        fields: [
          {
            key: 'so-other',
            label: 'Other screen-out reason (specify)',
            type: 'checkbox',
            visibleWhen: { field: 'overrideChoice', equals: 'screen-out' },
          },
          {
            key: 'so-other-text',
            label: 'Specify the reason',
            type: 'textarea',
            required: true,
            visibleWhen: { field: 'so-other', equals: true },
          },
        ],
      },
      {
        // Increment 97: the screen-in override reasons are an admin code table.
        key: 'screen-in-override',
        label: 'Screen-in override',
        fields: [
          {
            key: 'screen-in-override',
            label: 'Reasons',
            type: 'multiselect',
            codeTable: 'screen-in-override-reason',
            visibleWhen: { field: 'overrideChoice', equals: 'screen-in' },
          },
          {
            key: 'screen-in-override-other',
            label: 'Specify the reason',
            type: 'textarea',
            required: true,
            visibleWhen: { field: 'screen-in-override', includes: 'other' },
          },
        ],
      },
      {
        key: 'response-time-decision',
        label: 'Response time decision (complete for all screened in reports)',
        fields: [
          {
            key: 'responseTimeDecision',
            label: 'Response time decision',
            type: 'radio',
            codeTable: 'sdm-response-time-decision',
          },
          {
            key: 'immediateCriteria',
            label: 'Immediate response criteria',
            type: 'multiselect',
            codeTable: 'immediate-criterion',
            required: true,
            visibleWhen: { field: 'responseTimeDecision', equals: 'immediate' },
          },
          {
            key: 'rt-physical-abuse',
            label: 'Physical abuse-response within 24 hours',
            type: 'checkbox',
            visibleWhen: { field: 'responseTimeDecision', equals: 'no-immediate' },
          },
          {
            key: 'rt-neglect',
            label: 'Neglect-response within 5 days',
            type: 'checkbox',
            visibleWhen: { field: 'responseTimeDecision', equals: 'no-immediate' },
          },
        ],
      },
      {
        key: 'dangered-influence',
        label: 'Dangered influence',
        fields: [
          {
            key: 'infantCorporalPunishment',
            label:
              'Report includes allegation of abuse in which child is under 1 year old and has received corporal punishment.',
            type: 'radio',
            codeTable: 'yes-no',
          },
          { key: 'officerFirstName', label: 'Officer First Name', type: 'text', maxLength: 100 },
          { key: 'officerMiddleName', label: 'Officer Middle Name', type: 'text', maxLength: 100 },
          { key: 'officerLastName', label: 'Officer Last Name', type: 'text', maxLength: 100 },
          { key: 'officerBadgeNumber', label: 'Badge Number', type: 'text', maxLength: 50 },
          { key: 'officerRecordNumber', label: 'Record Number', type: 'text', maxLength: 50 },
          { key: 'dangerWorker', label: 'Worker', type: 'text', maxLength: 100 },
          { key: 'dangerSupervisor', label: 'Supervisor', type: 'text', maxLength: 100 },
        ],
      },
      {
        key: 'response-mandatory',
        label: 'Mandatory disqualifying criteria',
        fields: [
          { key: 'md-sexual-abuse', label: 'Sexual Abuse', type: 'checkbox' },
          { key: 'md-severity', label: 'Level of case severity/risk is moderate to high', type: 'checkbox' },
        ],
      },
      {
        key: 'worker',
        label: 'Your recommendation',
        fields: [
          {
            key: 'workerRequest',
            label: 'Your recommendation to the supervisor',
            type: 'radio',
            codeTable: 'sdm-worker-request',
            required: true,
          },
          { key: 'workerRequestReason', label: 'Reason for your request', type: 'textarea' },
        ],
      },
    ],
  },
  version: 1,
};

export const SDM_CODES: Record<string, { key: string; label: string }[]> = {
  // Increment 144: the override choice and the response time decision (CJAMS labels).
  'sdm-override-choice': [
    { key: 'none', label: 'No overrides apply' },
    {
      key: 'screen-out',
      label:
        'Screen out: One or more maltreatment types are marked, but referral will be screened out (mark all that apply)',
    },
    {
      key: 'screen-in',
      label:
        'Screen in: No maltreatment type is marked, but referral will be opened and assigned for child protective services (CPS) investigation (mark all that apply)',
    },
  ],
  'sdm-response-time-decision': [
    {
      key: 'immediate',
      label: 'Immediate response required based on one or more criteria below (mark all that apply):',
    },
    {
      key: 'no-immediate',
      label: 'No immediate response criteria exist and allegations include the following:',
    },
  ],
  'screen-in-override-reason': [
    { key: 'court-order', label: 'Court order for an investigation' },
    { key: 'other', label: 'Other (specify)' },
  ],
  // Increment 88: person record lists.
  'program-area': [
    { key: 'child-protection', label: 'Child protection' },
    { key: 'in-home-services', label: 'In-home services' },
  ],
  'sub-program-area': [
    { key: 'cps-ir', label: 'Investigative response' },
    { key: 'consolidated-services', label: 'Consolidated services' },
    { key: 'family-preservation', label: 'Family preservation services' },
    { key: 'kinship-navigator-services', label: 'Kinship navigator' },
  ],
  'program-end-reason': [{ key: 'left-household', label: 'Left the household' }],
  'marital-status': [{ key: 'single', label: 'Single (never married)' }],
  'yes-no-unknown': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'unknown', label: 'Unknown' },
  ],
  'worker-safety-question': [{ key: 'danger-to-worker', label: 'Danger to worker' }],
  // Increment 87: reporter role (CJAMS reporter details).
  'reporter-role': [
    { key: 'education', label: 'Education personnel' },
    { key: 'medical', label: 'Medical personnel' },
  ],
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'provider-setting': [
    { key: 'foster-home', label: 'Foster home' },
    { key: 'school', label: 'School' },
  ],
  'sdm-worker-request': [
    { key: 'agree', label: 'Agree with the screening tool result' },
    { key: 'faster', label: 'Request a faster response' },
    { key: 'screen-out', label: 'Request screen-out' },
  ],
  'screening-recommendation': [
    { key: 'screen-in', label: 'Screen in' },
    { key: 'screen-out', label: 'Screen out' },
    { key: 'non-cps', label: 'Accept as non-CPS (risk of harm services)' },
  ],
};

/** The draft's tool: the physical-abuse allegation opens its group. */
export const SDM_DRAFT = {
  formKey: 'cps-ir.sdm-screening',
  answers: null,
  openGroups: ['physical-abuse'],
  // Increment 86: allegation sub-types are the SDM items under each type.
  subtypes: {
    'physical-abuse': [
      { key: 'pa-non-accidental-injury', label: 'Non-accidental physical injury' },
      { key: 'pa-suspicious-injury', label: 'Injury that appears suspicious' },
    ],
    neglect: [{ key: 'gn-supervision', label: 'Inadequate supervision' }],
  },
  // Increment 144: which answers tick which greyed criterion (cps-ir.sdm-derived).
  derived: {
    'sa-molestation': ['md-sexual-abuse'],
    'pa-non-accidental-injury': ['rt-physical-abuse'],
    'pa-suspicious-injury': ['rt-physical-abuse'],
    'gn-supervision': ['rt-neglect'],
  },
};
export const SDM_SUBMITTED = {
  formKey: 'cps-ir.sdm-screening',
  answers: {
    providerInvolved: 'no',
    childFatality: 'no',
    traffickingConcern: 'no',
    'pa-non-accidental-injury': true,
    workerRequest: 'faster',
    workerRequestReason: 'SYN: the child has visible marks',
  },
  openGroups: ['physical-abuse'],
};
