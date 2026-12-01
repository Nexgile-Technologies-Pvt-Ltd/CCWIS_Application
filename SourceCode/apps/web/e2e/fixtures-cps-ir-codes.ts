/** CPS-IR code tables and the safety form (split from fixtures-cps-ir.ts). */

export const CODES: Record<string, { key: string; label: string }[]> = {
  // Increment 117: pathway change in either direction.
  'case-pathway': [
    { key: 'ir', label: 'Investigation' },
    { key: 'ar', label: 'Family assessment' },
  ],
  'finding-notice-method': [
    { key: 'mail', label: 'First-class mail' },
    { key: 'certified-mail', label: 'Certified mail' },
  ],
  'intake-contact-type': [
    { key: 'reporter-callback', label: 'Call back to the reporter' },
    { key: 'collateral', label: 'Collateral contact' },
  ],
  'intake-contact-method': [
    { key: 'phone', label: 'Phone' },
    { key: 'email', label: 'Email' },
  ],
  // Increment 148: the CJAMS communication values.
  'report-channel': [
    { key: 'email', label: 'E-mail' },
    { key: 'face-to-face', label: 'Face to Face' },
    { key: 'fax', label: 'Fax' },
    { key: 'hand-delivered', label: 'Hand Delivered' },
    { key: 'other', label: 'Other' },
    { key: 'phone', label: 'Phone' },
  ],
  'intake-recommendation': [
    { key: 'screen-in', label: 'Screen In' },
    { key: 'screen-out', label: 'Screen Out' },
  ],
  'intake-worker-status': [{ key: 'review', label: 'Review' }],
  'us-state': [
    { key: 'MN', label: 'Minnesota' },
    { key: 'WI', label: 'Wisconsin' },
  ],
  'maltreatment-type': [
    { key: 'physical-abuse', label: 'Physical abuse' },
    { key: 'neglect', label: 'Neglect' },
  ],
  'participant-role': [
    { key: 'alleged-victim', label: 'Alleged victim' },
    { key: 'alleged-maltreator', label: 'Alleged maltreator' },
  ],
  'relationship-type': [{ key: 'parent', label: 'Parent' }],
  // Increment 143 (CJAMS Person Role*).
  'person-role': [
    { key: 'in-household', label: 'In household' },
    { key: 'other', label: 'Other' },
  ],
  'immediate-criterion': [{ key: 'child-alone', label: 'Young child left alone' }],
  'screen-out-reason': [{ key: 'no-allegation', label: 'No maltreatment alleged' }],
  'contact-type': [
    { key: 'home-visit', label: 'Home visit' },
    { key: 'face-to-face', label: 'Face-to-face' },
  ],
  finding: [
    { key: 'indicated', label: 'Indicated' },
    { key: 'unsubstantiated', label: 'Unsubstantiated' },
    { key: 'ruled-out', label: 'Ruled Out' },
  ],
  'safety-decision': [
    { key: 'safe', label: 'Safe' },
    { key: 'safe-with-plan', label: 'Safe with a safety plan' },
  ],
  'risk-level': [
    { key: 'low', label: 'Low' },
    { key: 'moderate', label: 'Moderate' },
  ],
  'assessment-type': [
    { key: 'safety', label: 'Safety Assessment: CPS Response' },
    { key: 'risk', label: 'Risk Assessment: CPS Response' },
  ],
};

export const SAFETY_FORM = {
  definition: {
    key: 'cps-ir.safety-assessment',
    version: 1,
    sections: [
      {
        key: 'decision',
        label: 'Safety decision',
        fields: [
          {
            key: 'decision',
            label: 'Safety decision',
            type: 'select',
            required: true,
            codeTable: 'safety-decision',
          },
        ],
      },
    ],
  },
  version: 1,
};
