import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Service case closure and the service agreement, CJAMS parity (increment 93; In-Home Services
 * training video): the closure Status/Decision, and which closure checks the agency applies.
 */

/**
 * Agency settings: which closure checks apply (true) or not (false).
 * - v1 (increment 93): the CJAMS checklist items "All persons are Confirmed" and "All service logs
 *   have been completed with an actual start/end date".
 * - v2 (increment 156): the product's checks beyond the four CJAMS checklist items (an approved
 *   service plan, no plan version waiting, no child in out-of-home care, the Plan of Safe Care where
 *   the case type needs one) are switchable here and stay on (open question to the product owner).
 *   The closure record (reason and "what changed") is off: CJAMS asks only for optional Review
 *   Comments in the Status/Decision dialog (v3 45m04s–45m28s).
 */
export const CLOSURE_SETTINGS: DecisionTable = {
  key: 'casework.closure-settings',
  // v3 (increment 175): relationships-recorded, every child related to the alleged maltreator(s)
  // (CJAMS Kinship suite r23 "required for case closure"; the Risk of Harm document says not
  // mandatory): off by default (open question).
  // v4 (increment 190, ROA-39 and KIN-49): by case type. The CJAMS Case Closure Checklist of the
  // out-of-state ROA case (ROA OOS suite ROAOOS-009 r45) and the kinship case (Kinship suite r43)
  // has three items: no open custody, no MFRA/MFIRA waiting for approval, all persons confirmed. The
  // product's other checks are off for those case types by default and stay agency settings.
  version: 4,
  hitPolicy: 'FIRST',
  inputs: ['setting', 'caseType'],
  outputs: ['value'],
  rules: [
    ...[
      'service-logs-complete',
      'plan-approved',
      'no-plan-pending',
      'no-child-in-care',
      'safe-care-plan-approved',
    ].map((setting) => ({
      id: `three-item-checklist-${setting}`,
      when: [{ eq: setting }, { in: ['kin', 'roa-oos'] }],
      then: { value: false },
    })),
    { id: 'persons-confirmed', when: [{ eq: 'persons-confirmed' }], then: { value: true } },
    { id: 'service-logs-complete', when: [{ eq: 'service-logs-complete' }], then: { value: true } },
    { id: 'plan-approved', when: [{ eq: 'plan-approved' }], then: { value: true } },
    { id: 'no-plan-pending', when: [{ eq: 'no-plan-pending' }], then: { value: true } },
    { id: 'no-child-in-care', when: [{ eq: 'no-child-in-care' }], then: { value: true } },
    { id: 'safe-care-plan-approved', when: [{ eq: 'safe-care-plan-approved' }], then: { value: true } },
    { id: 'closure-recorded', when: [{ eq: 'closure-recorded' }], then: { value: false } },
    { id: 'relationships-recorded', when: [{ eq: 'relationships-recorded' }], then: { value: false } },
  ],
};

/**
 * Increment 121 (CJAMS closure checklist item 1: no client has an open legal custody record of
 * committed or co-committed to the agency, guardianship to the agency, shelter care, or committed
 * to another state): which open custody blocks closing a service case, by custodian (custodian-type).
 */
export const CLOSURE_CUSTODY: DecisionTable = {
  key: 'casework.closure-custody',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['custodian'],
  outputs: ['blocks'],
  rules: [
    { id: 'agency', when: [{ eq: 'agency' }], then: { blocks: true } },
    { id: 'other-agency', when: [{ eq: 'other-agency' }], then: { blocks: true } },
    { id: 'other', when: [{ any: true }], then: { blocks: false } },
  ],
};

/**
 * Increment 124 (CJAMS In-Home Services: the SAFE-C is due within 7 working days of the case being
 * accepted in services). When each template is due on a service case, counted from the case start
 * (the day the family worker was assigned). A template with no row uses the catalogue's dueDays as
 * calendar days. Agencies change the days or add rows for their own templates.
 * Increment 154: `noDue` — the template is never due on that case type. The in-home grid shows no
 * DUE DAYS (video v3 @37m42s), so the Maryland family risk reassessment and CANS-F, due in 60 days on
 * the CPS-IR grid (v1 @40m38s), are not due on an in-home case.
 */
export const ASSESSMENT_DUE: DecisionTable = {
  key: 'casework.assessment-due',
  // v3 (increment 190): the out-of-state ROA case (roa-oos) keeps the in-home rows.
  version: 3,
  hitPolicy: 'FIRST',
  inputs: ['caseType', 'template'],
  outputs: ['workingDays', 'noDue'],
  rules: [
    {
      id: 'in-home-safe-c',
      when: [{ in: ['in-home', 'roa-oos'] }, { eq: 'safe-c' }],
      then: { workingDays: 7, noDue: false },
    },
    {
      id: 'in-home-reassessment',
      when: [{ in: ['in-home', 'roa-oos'] }, { eq: 'md-family-risk-reassessment' }],
      then: { workingDays: 0, noDue: true },
    },
    {
      id: 'in-home-cans-f',
      when: [{ in: ['in-home', 'roa-oos'] }, { eq: 'cans-f' }],
      then: { workingDays: 0, noDue: true },
    },
  ],
};

export const CASEWORK_CLOSURE_RULES = [CLOSURE_SETTINGS, CLOSURE_CUSTODY, ASSESSMENT_DUE] as const;

export const CASEWORK_CLOSURE_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    // Increment 156 (CJAMS Status/Decision dialog, v3 45m04s): Status* showed "Closed"; the list was
    // not opened in the video (open question), so it holds that one value.
    key: 'closure-status',
    label: 'Closure status',
    values: [{ key: 'closed', label: 'Closed' }],
  },
  {
    // CJAMS showed "Close case"; the others are product defaults.
    key: 'closure-decision',
    label: 'Closure decision',
    values: [
      { key: 'close-case', label: 'Close case' },
      { key: 'close-transfer', label: 'Close and transfer to another program' },
      { key: 'close-family-moved', label: 'Close: the family moved out of the jurisdiction' },
    ],
  },
];
