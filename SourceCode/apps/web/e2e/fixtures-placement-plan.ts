/** A draft out-of-home placement plan (increment 28), synthetic. */
export const PLACEMENT_PLANS = [
  {
    id: '0199c000-0000-7000-8000-0000000000o1',
    versionNo: 1,
    status: 'draft',
    completedOn: null,
    courtApprovedOn: null,
    answers: null,
    signatures: [],
    checks: [
      { key: 'plan-recorded', label: 'The plan is written', met: false, detail: 'Missing' },
      {
        key: 'signatures-recorded',
        label: 'Required signatures recorded (signed, or why not)',
        met: false,
        detail: 'Missing: parent, agency',
      },
    ],
  },
];

export const PLACEMENT_PLAN_FORM = {
  definition: {
    key: 'casework.placement-plan',
    version: 1,
    sections: [
      {
        key: 'placement',
        label: 'The placement',
        fields: [
          { key: 'reasons', label: 'Why the child is in placement', type: 'textarea', required: true },
        ],
      },
    ],
  },
  version: 1,
};

export const PLACEMENT_PLAN_CODES: Record<string, { key: string; label: string }[]> = {
  'plan-signatory': [
    { key: 'parent', label: 'Parent or guardian' },
    { key: 'agency', label: 'Agency' },
  ],
};
