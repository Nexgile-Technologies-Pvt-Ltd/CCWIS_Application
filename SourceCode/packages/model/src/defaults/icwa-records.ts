import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Records shared with a child's tribe (increment 79; product owner Q22-1, "check the MN requirements
 * and build it accordingly"). The worker records the tribe's request, what is shared, and how; the
 * case supervisor approves the release when `icwa.settings` disclosure-approval is `yes`.
 *
 * Minnesota: on request, at any stage, the agency gives the tribal social services agency access to
 * all files about the child and may require a written data-protection agreement first (Minn. Stat.
 * 260.771 subd. 2d; 260.761 subd. 2(g) and 6a). Federal: the placement record within 14 days of a
 * request (25 CFR 23.141); records follow a transfer of jurisdiction (25 CFR 23.119). The court file
 * itself goes from the court administrator (Minn. R. Juv. Prot. P. 31.03).
 */
export const TRIBAL_DISCLOSURE: WorkflowDefinition = {
  key: 'icwa.tribal-disclosure',
  version: 1,
  initial: 'requested',
  states: [
    { key: 'requested', label: 'Requested by the tribe' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'approved', label: 'Ready to share' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'disclosed', label: 'Shared with the tribe', terminal: true },
  ],
  transitions: [
    { action: 'submit', from: ['requested', 'returned'], to: 'submitted', roles: ['icwa.record.use'] },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
    // Agencies that do not need an approval (disclosure-approval no) go straight to ready.
    { action: 'ready', from: ['requested', 'returned'], to: 'approved', roles: ['icwa.record.use'] },
    { action: 'disclose', from: ['approved'], to: 'disclosed', roles: ['icwa.record.use'] },
  ],
};

/**
 * Agency choices for ICWA and Minnesota additions (increment 79):
 * - `disclosure-approval`: `yes` (default) the case supervisor approves a release to the tribe.
 * - `require-data-agreement`: `yes` needs the tribe's data-protection agreement reference before
 *   sharing (Minn. Stat. 260.771 subd. 2d allows the agency to require one); default `no`.
 * - `case-file-days`, `placement-record-days` (14, 25 CFR 23.141), `transfer-days`: when each kind
 *   of request is due, counted from the request.
 * - `disclose-on-transfer`: `yes` opens a records request when a transfer to tribal court is recorded.
 * - `objection-days`: days to object to a transfer request (15, Minn. R. Juv. Prot. P. 31.01).
 */
export const ICWA_SETTINGS: DecisionTable = {
  key: 'icwa.settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'disclosure-approval', when: [{ eq: 'disclosure-approval' }], then: { value: 'yes' } },
    { id: 'require-data-agreement', when: [{ eq: 'require-data-agreement' }], then: { value: 'no' } },
    { id: 'case-file-days', when: [{ eq: 'case-file-days' }], then: { value: 10 } },
    { id: 'placement-record-days', when: [{ eq: 'placement-record-days' }], then: { value: 14 } },
    { id: 'transfer-days', when: [{ eq: 'transfer-days' }], then: { value: 10 } },
    { id: 'disclose-on-transfer', when: [{ eq: 'disclose-on-transfer' }], then: { value: 'yes' } },
    { id: 'objection-days', when: [{ eq: 'objection-days' }], then: { value: 15 } },
  ],
};

export const ICWA_RECORDS_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'transfer-request-method',
    label: 'How the transfer was asked for (Minn. Stat. 260.763 subd. 4)',
    values: [
      { key: 'written-motion', label: 'Written motion' },
      { key: 'oral-on-record', label: 'Orally, on the record' },
    ],
  },
  {
    key: 'transfer-good-cause',
    label: 'Good cause to deny a transfer (Minn. Stat. 260.763 subd. 5)',
    values: [
      { key: 'no-tribal-forum', label: 'The tribe has no tribal court or other forum' },
      {
        key: 'undue-hardship',
        label: 'Evidence cannot be presented in the tribal court without undue hardship',
      },
    ],
  },
  {
    key: 'disclosure-kind',
    label: 'Records requested by the tribe',
    values: [
      { key: 'case-file', label: 'Access to the agency case file (Minn. Stat. 260.771 subd. 2d)' },
      { key: 'placement-record', label: 'Placement record (25 CFR 23.141)' },
      { key: 'transfer', label: 'Records after a transfer to tribal court (25 CFR 23.119)' },
    ],
  },
  {
    key: 'disclosure-content',
    label: 'Records shared',
    values: [
      { key: 'case-plan', label: 'Case plan and out-of-home placement plan' },
      { key: 'assessments', label: 'Assessments and investigations' },
      { key: 'court', label: 'Petitions and court orders held by the agency' },
      { key: 'placements', label: 'Placement history and preference efforts' },
      { key: 'health-education', label: 'Health and education records' },
      { key: 'contacts', label: 'Contacts and visits' },
      { key: 'documents', label: 'Case documents' },
    ],
  },
  {
    key: 'disclosure-method',
    label: 'How records were shared',
    values: [
      { key: 'secure-portal', label: 'Secure portal' },
      { key: 'encrypted-email', label: 'Encrypted email' },
      { key: 'paper', label: 'Paper copies' },
      { key: 'inspection', label: 'Inspection at the agency' },
    ],
  },
];

export const ICWA_RECORDS_WORKFLOWS = [TRIBAL_DISCLOSURE] as const;
export const ICWA_RECORDS_RULES = [ICWA_SETTINGS] as const;
