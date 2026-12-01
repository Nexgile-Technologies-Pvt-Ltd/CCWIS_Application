import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { ICPC_PRIORITY_CLOSURE, ICPC_PRIORITY_CODE_TABLES } from './icpc-priority.js';

/**
 * An outgoing ICPC request (Minnesota RFP flow `mn-wf-icpc-outgoing`, FR8.95–FR8.113; increment 49).
 * The family worker drafts it; submission is blocked until the required documents are complete
 * (FR8.99, FR8.100); the state compact administrator reviews it and approves it for sending; the
 * receiving state's decision is recorded; the worker closes it when the placement ends and can
 * reopen it.
 */
export const ICPC_OUTGOING: WorkflowDefinition = {
  key: 'icpc.outgoing',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'under-review', label: 'With the compact administrator' },
    { key: 'sent', label: 'Sent to the receiving state' },
    { key: 'approved', label: 'Placement approved by the receiving state' },
    { key: 'denied', label: 'Placement denied by the receiving state' },
    { key: 'closed', label: 'Closed' },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft'],
      to: 'under-review',
      roles: ['icpc.request.use'],
      guards: ['documents-complete'],
    },
    {
      action: 'send',
      from: ['under-review'],
      to: 'sent',
      approval: { approverRoles: ['icpc.request.approve'] },
    },
    { action: 'return', from: ['under-review'], to: 'draft', roles: ['icpc.request.approve'] },
    { action: 'resend', from: ['sent'], to: 'sent', roles: ['icpc.request.approve'] },
    { action: 'receiving-approved', from: ['sent'], to: 'approved', roles: ['icpc.request.approve'] },
    { action: 'receiving-denied', from: ['sent'], to: 'denied', roles: ['icpc.request.approve'] },
    { action: 'close', from: ['draft', 'approved', 'denied'], to: 'closed', roles: ['icpc.request.use'] },
    { action: 'reopen', from: ['closed'], to: 'draft', roles: ['icpc.request.use'] },
  ],
};

/**
 * An incoming ICPC request (Minnesota RFP flow `mn-wf-icpc-incoming`, FR8.98, FR8.102, FR8.125–FR8.127;
 * increment 50). The state compact administrator registers another state's request (one record per
 * child) and assigns a local worker; the worker completes the home study within the compact
 * timeline and recommends; the administrator records the decision sent back; while the child is
 * placed here the worker records supervision reports; either closes it.
 */
export const ICPC_INCOMING: WorkflowDefinition = {
  key: 'icpc.incoming',
  version: 1,
  initial: 'received',
  states: [
    { key: 'received', label: 'Received' },
    { key: 'assigned', label: 'Home study in progress' },
    { key: 'home-study-done', label: 'Home study done' },
    { key: 'approved', label: 'Placement approved; supervising' },
    { key: 'denied', label: 'Placement denied' },
    { key: 'closed', label: 'Closed', terminal: true },
  ],
  transitions: [
    { action: 'assign', from: ['received', 'assigned'], to: 'assigned', roles: ['icpc.request.approve'] },
    { action: 'record-home-study', from: ['assigned'], to: 'home-study-done', roles: ['icpc.request.use'] },
    { action: 'approve', from: ['home-study-done'], to: 'approved', roles: ['icpc.request.approve'] },
    { action: 'deny', from: ['home-study-done'], to: 'denied', roles: ['icpc.request.approve'] },
    {
      action: 'close',
      from: ['received', 'approved', 'denied'],
      to: 'closed',
      roles: ['icpc.request.use', 'icpc.request.approve'],
    },
  ],
};

/** Compact timeframes (days); the home study is due this many days after assignment. */
export const ICPC_TIMEFRAMES: DecisionTable = {
  key: 'icpc.timeframes',
  // v2 (increment 62, Q50-2): how often the local worker reports on a child placed here.
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['days'],
  rules: [
    { id: 'home-study', when: [{ eq: 'home-study-days' }], then: { days: 60 } },
    { id: 'supervision-report', when: [{ eq: 'supervision-report-days' }], then: { days: 90 } },
  ],
};

/**
 * Agency choices for ICPC requests (increment 61, Q49-2 and Q49-3; increment 62, Q50-1):
 * - `checklist-by`: who completes the required-documents checklist: `worker` (the family worker,
 *   before submitting), `administrator` (the compact administrator, before sending) or `either`.
 *   The administrator always needs it complete to send.
 * - `denial-review`: `yes` gives the family worker a task to review the case plan and placement plan
 *   when the receiving state denies the placement; `denial-review-days` is when it is due.
 * - `courtesy-case`: `yes` opens a person record and a courtesy-supervision case when an incoming
 *   request is approved, so the child's visits are recorded as contacts on a case.
 * - `close-courtesy-case` (v3, increment 74, Q62-1): `yes` closes the courtesy-supervision case when
 *   its incoming request is closed; `no` leaves the case for the worker's own closure request.
 */
export const ICPC_SETTINGS: DecisionTable = {
  key: 'icpc.settings',
  // v2 (increment 62, Q50-1): open a person record and a courtesy-supervision case on approval.
  // v3 (increment 74, Q62-1): closing the incoming request closes the courtesy case.
  version: 3,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'checklist-by', when: [{ eq: 'checklist-by' }], then: { value: 'worker' } },
    { id: 'denial-review', when: [{ eq: 'denial-review' }], then: { value: 'no' } },
    { id: 'denial-review-days', when: [{ eq: 'denial-review-days' }], then: { value: 10 } },
    { id: 'courtesy-case', when: [{ eq: 'courtesy-case' }], then: { value: 'yes' } },
    { id: 'close-courtesy-case', when: [{ eq: 'close-courtesy-case' }], then: { value: 'yes' } },
  ],
};

/**
 * Which placements in another state need an approved ICPC request before the supervisor approves
 * them (increment 65, Q53-1), by placement setting. The product default keeps the check to adoption
 * (increment 53); an agency adds a row per setting, e.g. foster-family-relative, to require it there.
 * Placements outside the United States are not covered by the ICPC.
 */
export const ICPC_PLACEMENT_CHECK: DecisionTable = {
  key: 'casework.icpc-placement-check',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['requiresIcpc'],
  rules: [{ id: 'none', when: [{ any: true }], then: { requiresIcpc: false } }],
};

/** The documents an outgoing request needs, by placement type (FR8.99). */
export const ICPC_REQUIRED_DOCUMENTS: DecisionTable = {
  key: 'icpc.required-documents',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['placementType'],
  outputs: ['documents'],
  rules: [
    {
      id: 'residential',
      when: [{ eq: 'residential' }],
      then: { documents: 'form-100a,court-order,case-history,financial-medical-plan,facility-acceptance' },
    },
    {
      id: 'adoptive',
      when: [{ eq: 'adoptive' }],
      then: { documents: 'form-100a,court-order,case-history,case-plan,financial-medical-plan,tpr-order' },
    },
    {
      id: 'family',
      when: [{ any: true }],
      then: { documents: 'form-100a,court-order,case-history,case-plan,financial-medical-plan' },
    },
  ],
};

const STATES: [string, string][] = [
  ['AL', 'Alabama'],
  ['AK', 'Alaska'],
  ['AZ', 'Arizona'],
  ['AR', 'Arkansas'],
  ['CA', 'California'],
  ['CO', 'Colorado'],
  ['CT', 'Connecticut'],
  ['DE', 'Delaware'],
  ['DC', 'District of Columbia'],
  ['FL', 'Florida'],
  ['GA', 'Georgia'],
  ['HI', 'Hawaii'],
  ['ID', 'Idaho'],
  ['IL', 'Illinois'],
  ['IN', 'Indiana'],
  ['IA', 'Iowa'],
  ['KS', 'Kansas'],
  ['KY', 'Kentucky'],
  ['LA', 'Louisiana'],
  ['ME', 'Maine'],
  ['MD', 'Maryland'], // generic-names: allow (the US state list names every state)
  ['MA', 'Massachusetts'],
  ['MI', 'Michigan'],
  ['MN', 'Minnesota'],
  ['MS', 'Mississippi'],
  ['MO', 'Missouri'],
  ['MT', 'Montana'],
  ['NE', 'Nebraska'],
  ['NV', 'Nevada'],
  ['NH', 'New Hampshire'],
  ['NJ', 'New Jersey'],
  ['NM', 'New Mexico'],
  ['NY', 'New York'],
  ['NC', 'North Carolina'],
  ['ND', 'North Dakota'],
  ['OH', 'Ohio'],
  ['OK', 'Oklahoma'],
  ['OR', 'Oregon'],
  ['PA', 'Pennsylvania'],
  ['PR', 'Puerto Rico'],
  ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'],
  ['SD', 'South Dakota'],
  ['TN', 'Tennessee'],
  ['TX', 'Texas'],
  ['UT', 'Utah'],
  ['VT', 'Vermont'],
  ['VI', 'U.S. Virgin Islands'],
  ['VA', 'Virginia'],
  ['WA', 'Washington'],
  ['WV', 'West Virginia'],
  ['WI', 'Wisconsin'],
  ['WY', 'Wyoming'],
];

export const ICPC_CODE_TABLES: readonly CodeTableDefault[] = [
  ...ICPC_PRIORITY_CODE_TABLES,
  {
    key: 'us-state',
    label: 'U.S. state or territory',
    values: STATES.map(([key, label]) => ({ key, label })),
  },
  {
    key: 'icpc-placement-type',
    label: 'ICPC placement type',
    values: [
      { key: 'parent', label: 'Parent' },
      { key: 'relative', label: 'Relative' },
      { key: 'foster-family', label: 'Foster family' },
      { key: 'adoptive', label: 'Adoptive family' },
      { key: 'residential', label: 'Residential facility' },
    ],
  },
  {
    key: 'icpc-document',
    label: 'ICPC required document',
    values: [
      { key: 'form-100a', label: 'ICPC-100A request form' },
      { key: 'court-order', label: 'Court order giving the agency jurisdiction' },
      { key: 'case-history', label: "The child's social and case history" },
      { key: 'case-plan', label: 'Current case plan' },
      { key: 'financial-medical-plan', label: 'Financial and medical plan' },
      { key: 'facility-acceptance', label: "The facility's acceptance letter" },
      { key: 'tpr-order', label: 'Termination of parental rights or relinquishment' },
      // Increment 180: the priority request form (Regulation No. 7).
      { key: 'form-101', label: 'ICPC-101 priority placement request with the court order' },
    ],
  },
];

export { ICPC_PRIORITY_CLOSURE, ICPC_PRIORITY_CODE_TABLES } from './icpc-priority.js';
export const ICPC_WORKFLOWS = [ICPC_OUTGOING, ICPC_INCOMING] as const;
export const ICPC_RULES = [
  ICPC_PRIORITY_CLOSURE,
  ICPC_REQUIRED_DOCUMENTS,
  ICPC_TIMEFRAMES,
  ICPC_SETTINGS,
  ICPC_PLACEMENT_CHECK,
] as const;
