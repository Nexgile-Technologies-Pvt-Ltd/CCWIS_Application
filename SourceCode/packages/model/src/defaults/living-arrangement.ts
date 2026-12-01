import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Living arrangements (FD 15 ¶204-282; MAP r216-260): where a child lives besides the paid placement,
 * also when the child is not in the agency's custody (a parent's home, college). A runaway starts
 * the missing-child report to law enforcement and the national clearinghouse within 24 hours
 * (42 U.S.C. 671(a)(35)); a hospitalization type adds a hospitalization to the child's health record
 * once the supervisor approves it (FD 15 ¶280).
 */

const row = (
  id: string,
  when: unknown,
  then: Partial<{
    reportHours: number;
    reportLabel: string;
    healthRecordType: string;
    overlapFamily: string;
    relationshipRequired: boolean;
    hospitalizationType: string;
    approvalMessage: string;
  }>,
) => ({
  id,
  when: [when as { eq: string }],
  then: {
    reportHours: 0,
    reportLabel: '',
    healthRecordType: '',
    endClosesReport: false,
    // Increment 176: CJAMS always routes a living arrangement to the supervisor (FD 15 ¶228-238).
    needsApproval: true,
    overlapFamily: '',
    relationshipRequired: false,
    hospitalizationType: '',
    approvalMessage: '',
    ...then,
  },
});

/** Increment 229 (OOH-D-47, spec part A S27): what the approver of a hospital type is told. */
export const HOSPITAL_APPROVAL_MESSAGE =
  'Please check the Hospitalization tab, found on the Person Profile → Health tab → Hospitalization sub tab, and ensure all information is filled out accurately.';

export const LIVING_ARRANGEMENT_RULES: DecisionTable = {
  key: 'casework.living-arrangement',
  // v2 (increment 20): healthRecordType, the record a stay adds to the child's health history.
  // v3 (increment 24, Q9-1): endClosesReport, whether ending the arrangement closes its report timer.
  // v4 (increment 27, Q20-1): needsApproval, whether the supervisor approves the arrangement.
  // v5 (increment 176): approval on for every type; overlapFamily (types of one family may not
  // overlap: kin, hospital; empty may overlap anything, FD 15 ¶240-245); relationshipRequired.
  // v6 (increment 184, OOH-51): hospitalizationType, the CJAMS derived "Type of Hospitalization"
  // (code table hospitalization-type; FD 15 img20 shows "Medical" for ER Medical).
  // v7 (increment 229, OOH-D-47): approvalMessage, the information the approver sees after
  // approving (hospital types: check the child's Health › Hospitalization record).
  version: 7,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: [
    'reportHours',
    'reportLabel',
    'healthRecordType',
    'endClosesReport',
    'needsApproval',
    'overlapFamily',
    'relationshipRequired',
    'hospitalizationType',
    'approvalMessage',
  ],
  rules: [
    row(
      'runaway',
      { eq: 'runaway' },
      { reportHours: 24, reportLabel: 'Report the missing child to law enforcement and the clearinghouse' },
    ),
    row(
      'hospital-medical',
      { in: ['er-medical', 'inpatient-medical'] },
      {
        healthRecordType: 'hospitalization',
        overlapFamily: 'hospital',
        hospitalizationType: 'medical',
        approvalMessage: HOSPITAL_APPROVAL_MESSAGE,
      },
    ),
    row(
      'hospital-psychiatric',
      { in: ['er-psychiatric', 'inpatient-psychiatric'] },
      {
        healthRecordType: 'hospitalization',
        overlapFamily: 'hospital',
        hospitalizationType: 'psychiatric',
        approvalMessage: HOSPITAL_APPROVAL_MESSAGE,
      },
    ),
    row(
      'hospital',
      { eq: 'hospital' },
      {
        healthRecordType: 'hospitalization',
        overlapFamily: 'hospital',
        hospitalizationType: 'other',
        approvalMessage: HOSPITAL_APPROVAL_MESSAGE,
      },
    ),
    row('relative-kin', { eq: 'relative-fictive-kin' }, { overlapFamily: 'kin', relationshipRequired: true }),
    row('other', { any: true }, {}),
  ],
};

export const LIVING_ARRANGEMENT_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // Increment 184 (OOH-51): the CJAMS "Type of Hospitalization", derived from the living
    // arrangement type. "Medical" is seen (FD 15 img20); Psychiatric and Other are PLACEHOLDERS (Q184-1).
    key: 'hospitalization-type',
    label: 'Type of hospitalization',
    values: [
      { key: 'medical', label: 'Medical' },
      { key: 'psychiatric', label: 'Psychiatric' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    // CJAMS values seen in FD 15 ¶222, ¶243 and img19; CJAMS ref 76 has more (Q176-4). DJS Funded
    // Facility is Maryland-only and left out. Runaway, detention, respite and hospital stay from before.
    key: 'living-arrangement-type',
    label: 'Living arrangement',
    values: [
      { key: 'fathers-home', label: "Father's Home" },
      { key: 'mothers-home', label: "Mother's Home" },
      { key: 'relative-fictive-kin', label: 'Relative / Fictive Kin Home' },
      { key: 'foster-care-home', label: 'Foster Care - Home' },
      { key: 'college', label: 'College' },
      // Increment 229 (OOH-D-37, Q-7; spec part B, B7): may overlap, no health record.
      { key: 'juvenile-services-facility', label: 'Juvenile services funded facility/not detention' },
      // Increment 229 (gap part A, OOH-50): may overlap, no health record.
      { key: 'summer-camp', label: 'Summer camp' },
      { key: 'er-medical', label: 'ER Medical' },
      { key: 'er-psychiatric', label: 'ER Psychiatric' },
      { key: 'inpatient-medical', label: 'Inpatient Medical Care' },
      { key: 'inpatient-psychiatric', label: 'Inpatient Psychiatric Hospital' },
      { key: 'hospital', label: 'Hospital (other)' },
      { key: 'runaway', label: 'Runaway or missing', federalMapping: { afcars: 'runaway' } },
      { key: 'detention', label: 'Juvenile detention' },
      { key: 'respite', label: 'Respite care' },
    ],
  },
];

/** A living arrangement the supervisor approves (Q20-1, increment 27; always, increment 176). */
export const LIVING_ARRANGEMENT_FLOW: WorkflowDefinition = {
  key: 'casework.living-arrangement',
  // v2 (increment 176): CJAMS status words Review / Approved.
  // v3 (increment 229, OOH-D-42, Q-6): a returned arrangement stays open and editable and is sent
  // again (resubmit); its worker may also edit one still in Review (edit keeps the state).
  version: 3,
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Review' },
    { key: 'active', label: 'Approved' },
    { key: 'returned', label: 'Returned' },
  ],
  transitions: [
    {
      action: 'approve',
      from: ['submitted'],
      to: 'active',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
    { action: 'edit', from: ['submitted'], to: 'submitted', roles: ['casework.case.use'] },
    { action: 'edit', from: ['returned'], to: 'returned', roles: ['casework.case.use'] },
    { action: 'resubmit', from: ['returned'], to: 'submitted', roles: ['casework.case.use'] },
  ],
};

/**
 * Increment 229 (OOH-D-45, Q-8): the hospital's discharge recommendation and the child's actual
 * placement after discharge. The reference lists are not in the source: these values are
 * PLACEHOLDERS the agency replaces.
 */
const DISCHARGE_PLACEHOLDERS = [
  { key: 'home-with-caregiver', label: 'Home with caregiver' },
  { key: 'current-placement', label: 'Current placement' },
  { key: 'new-placement', label: 'New placement' },
  { key: 'residential-treatment', label: 'Residential treatment' },
  { key: 'other', label: 'Other' },
];
export const HOSPITAL_DISCHARGE_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'hospital-discharge-recommendation',
    label: 'Discharge recommendation from the hospital',
    values: DISCHARGE_PLACEHOLDERS,
  },
  {
    key: 'placement-after-discharge',
    label: 'Actual placement after discharge',
    values: DISCHARGE_PLACEHOLDERS,
  },
];

/**
 * Increment 229 (spec part A, OOH-26; the out-of-home rule): where a child's living arrangement is
 * recorded, by the child's open program areas. A child with an open program this table sends to
 * the placement tab records living arrangements there (with approval), not on the person profile.
 * The first open program with a `placement-tab` answer decides; otherwise the profile keeps it.
 */
export const LIVING_ARRANGEMENT_ENTRY: DecisionTable = {
  key: 'casework.living-arrangement-entry',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['programArea'],
  outputs: ['entry'],
  rules: [
    { id: 'out-of-home', when: [{ eq: 'out-of-home' }], then: { entry: 'placement-tab' } },
    { id: 'other', when: [{ any: true }], then: { entry: 'profile' } },
  ],
};
