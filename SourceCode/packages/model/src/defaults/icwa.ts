import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Indian Child Welfare Act (25 CFR 23; data model §2.10; MN RFP FR5; increment 16). Federal ICWA is
 * CORE for every client; state additions such as Minnesota's MIFPA are configuration. The worker
 * asks every participant whether there is reason to know the child is an Indian child, records the
 * tribal affiliation and a provisional determination that the supervisor confirms, and sends one
 * notice per proceeding to every tribe, the BIA and the parents. Gated hearings cannot be recorded
 * as held until the notice was sent at least the configured number of days before (25 CFR 23.111).
 *
 * Tribe values are SYNTHETIC placeholders; each agency loads the federally recognised tribes it
 * works with.
 */
export const ICWA_DETERMINATION: WorkflowDefinition = {
  key: 'icwa.determination',
  version: 1,
  initial: 'provisional',
  states: [
    { key: 'provisional', label: 'Provisional' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'confirmed', label: 'Confirmed' },
    { key: 'superseded', label: 'Replaced by a newer determination', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['provisional', 'returned'],
      to: 'submitted',
      roles: ['icwa.record.use'],
      guards: ['inquiry-recorded', 'tribe-when-applies'],
    },
    {
      action: 'confirm',
      from: ['submitted'],
      to: 'confirmed',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

/** Hearings that need ICWA notice first, and how many days before (25 CFR 23.111: 10 days). */
export const ICWA_GATED_HEARINGS: DecisionTable = {
  key: 'icwa.gated-hearings',
  // v2 (increment 24, Q16-1): countFrom, whether the days count from sending or the tribes' receipt.
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['hearingType'],
  outputs: ['gated', 'noticeDays', 'countFrom'],
  rules: [
    {
      id: 'adjudicatory',
      when: [{ eq: 'adjudicatory' }],
      then: { gated: true, noticeDays: 10, countFrom: 'sent' },
    },
    {
      id: 'disposition',
      when: [{ eq: 'disposition' }],
      then: { gated: true, noticeDays: 10, countFrom: 'sent' },
    },
    {
      id: 'permanency',
      when: [{ eq: 'permanency' }],
      then: { gated: true, noticeDays: 10, countFrom: 'sent' },
    },
    { id: 'tpr', when: [{ eq: 'tpr' }], then: { gated: true, noticeDays: 10, countFrom: 'sent' } },
    { id: 'other', when: [{ any: true }], then: { gated: false, noticeDays: 0, countFrom: 'sent' } },
  ],
};

export const ICWA_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'icwa-respondent',
    label: 'Who was asked',
    values: [
      { key: 'parent', label: 'Parent' },
      { key: 'extended-family', label: 'Extended family member' },
      { key: 'child', label: 'The child' },
      { key: 'custodian', label: 'Indian custodian or caregiver' },
      { key: 'other', label: 'Other participant' },
    ],
  },
  {
    key: 'icwa-response',
    label: 'Answer',
    values: [
      { key: 'reason-to-know', label: 'Reason to know the child is an Indian child' },
      { key: 'no-reason-to-know', label: 'No reason to know' },
      { key: 'unknown', label: 'Does not know' },
    ],
  },
  {
    key: 'tribe',
    label: 'Tribe',
    values: [
      { key: 'syn-tribe-a', label: 'SYN Tribe A (synthetic)' },
      { key: 'syn-tribe-b', label: 'SYN Tribe B (synthetic)' },
      { key: 'syn-band-c', label: 'SYN Band C (synthetic)' },
    ],
  },
  {
    key: 'affiliation-status',
    label: 'Affiliation',
    values: [
      { key: 'member', label: 'Enrolled member' },
      { key: 'eligible', label: 'Eligible for membership' },
      { key: 'claimed', label: 'Claimed, not yet verified' },
    ],
  },
  {
    key: 'notice-method',
    label: 'How the notice was sent',
    values: [
      { key: 'registered-mail', label: 'Registered mail, return receipt requested' },
      { key: 'certified-mail', label: 'Certified mail, return receipt requested' },
      { key: 'electronic', label: 'Electronic (agreed with the tribe)' },
    ],
  },
  {
    key: 'tribal-response',
    label: 'Response',
    values: [
      { key: 'member', label: 'The child is a member' },
      { key: 'eligible', label: 'The child is eligible for membership' },
      { key: 'not-member', label: 'Not a member or eligible' },
      { key: 'will-intervene', label: 'The tribe will intervene' },
      { key: 'declines', label: 'The tribe declines to intervene' },
      { key: 'no-response', label: 'No response' },
    ],
  },
  // Increment 22: transfer of jurisdiction to tribal court (25 CFR 23.115–23.119).
  {
    key: 'transfer-requester',
    label: 'Who asked for the transfer',
    values: [
      { key: 'parent', label: 'A parent' },
      { key: 'indian-custodian', label: 'The Indian custodian' },
      { key: 'tribe', label: 'The tribe' },
    ],
  },
  {
    key: 'transfer-outcome',
    label: 'Outcome of the transfer request',
    values: [
      { key: 'transferred', label: 'Transferred to the tribal court' },
      { key: 'tribal-court-declined', label: 'The tribal court declined the transfer' },
      { key: 'denied', label: 'Denied by the state court for good cause' },
      { key: 'withdrawn', label: 'Request withdrawn' },
    ],
  },
];

/**
 * What each transfer outcome needs first (25 CFR 23.117–23.118): the state court's findings, and
 * whether they found good cause to deny. A withdrawn request needs neither.
 */
export const ICWA_TRANSFER_OUTCOMES: DecisionTable = {
  key: 'icwa.transfer-outcome',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['outcome'],
  outputs: ['requiresFindings', 'goodCauseToDeny'],
  rules: [
    {
      id: 'transferred',
      when: [{ eq: 'transferred' }],
      then: { requiresFindings: true, goodCauseToDeny: false },
    },
    {
      id: 'tribal-declined',
      when: [{ eq: 'tribal-court-declined' }],
      then: { requiresFindings: true, goodCauseToDeny: false },
    },
    { id: 'denied', when: [{ eq: 'denied' }], then: { requiresFindings: true, goodCauseToDeny: true } },
    {
      id: 'withdrawn',
      when: [{ eq: 'withdrawn' }],
      then: { requiresFindings: false, goodCauseToDeny: null },
    },
  ],
};

export const ICWA_WORKFLOWS = [ICWA_DETERMINATION] as const;
export const ICWA_RULES = [ICWA_GATED_HEARINGS, ICWA_TRANSFER_OUTCOMES] as const;
