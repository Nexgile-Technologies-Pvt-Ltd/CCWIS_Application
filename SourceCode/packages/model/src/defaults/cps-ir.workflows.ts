import type { WorkflowDefinition } from '@ccwis/engine-workflow';

/**
 * CPS-IR workflow definitions shipped as product defaults (ADR-0004). Agencies change them through
 * change packages; records keep the version they started on. Derived from model2.json flow
 * `cps-ir` (12 stages, 8 approvals); reference event codes and numeric statuses are not carried over.
 *
 * Transition "roles" are capabilities (permission keys at `use` or higher), never role names (PR10).
 */
export const CPS_IR_REPORT: WorkflowDefinition = {
  key: 'cps-ir.report',
  // v2 (increment 85): the SDM screening tool is completed before submit (when the agency requires it);
  // v3 (increment 100, CJAMS 'Navigate to Narrative'): the supervisor screens in a screened-out report directly.
  // v5 (increment 148, CJAMS Narrative tab): the History Clearance Information (intake.purpose-fields).
  version: 5,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'pending-approval', label: 'Waiting for screening decision' },
    { key: 'returned', label: 'Returned to intake worker' },
    { key: 'screened-in', label: 'Screened in', terminal: true },
    { key: 'screened-out', label: 'Screened out', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'pending-approval',
      roles: ['intake.report.use'],
      // v4 (increment 119; CJAMS intake): the narrative, the incident details and a known reporter are required.
      guards: [
        'has-victim-and-maltreator',
        'has-allegation',
        'narrative-recorded',
        'incident-recorded',
        'reporter-recorded',
        'history-clearance-recorded',
        'sdm-completed',
        'delay-reason-when-late',
      ],
    },
    {
      action: 'screen-in',
      from: ['pending-approval'],
      to: 'screened-in',
      guards: ['worker-chosen'],
      approval: { approverRoles: ['intake.report.decide'] },
    },
    {
      action: 'screen-out',
      from: ['pending-approval'],
      to: 'screened-out',
      approval: { approverRoles: ['intake.report.decide'] },
    },
    { action: 'return', from: ['pending-approval'], to: 'returned', roles: ['intake.report.decide'] },
    {
      action: 'override-screen-out',
      from: ['screened-in'],
      to: 'screened-out',
      roles: ['intake.report.decide'],
      guards: ['within-override-window'],
    },
    {
      action: 'override-screen-in',
      from: ['screened-out'],
      to: 'screened-in',
      roles: ['intake.report.decide'],
      guards: ['worker-chosen', 'within-override-window'],
    },
    {
      action: 'override-return',
      from: ['screened-in', 'screened-out'],
      to: 'returned',
      roles: ['intake.report.decide'],
      guards: ['within-override-window'],
    },
  ],
};

export const CPS_IR_INVESTIGATION: WorkflowDefinition = {
  key: 'cps-ir.investigation',
  // v2 (increment 90): everyone on the case confirmed before completion (investigation.completion-settings).
  // v3 (increment 117; CJAMS CPS-IR completion): an approved SAFE-C for each alleged victim and every
  // other child in the household, not the victims only.
  version: 3,
  initial: 'assigned',
  states: [
    { key: 'assigned', label: 'Assigned, not yet accepted' },
    { key: 'open', label: 'Investigation open' },
    { key: 'completion-requested', label: 'Completion requested' },
    { key: 'completed', label: 'Completed' },
    { key: 'appeal', label: 'Under appeal' },
    { key: 'appeal-decided', label: 'Appeal decided' },
    { key: 'expunged', label: 'Expunged', terminal: true },
    { key: 'cancelled', label: 'Cancelled (intake overridden)', terminal: true },
  ],
  transitions: [
    { action: 'accept', from: ['assigned'], to: 'open', roles: ['investigation.case.use'] },
    {
      action: 'request-completion',
      from: ['open'],
      to: 'completion-requested',
      roles: ['investigation.case.use'],
      guards: [
        'face-to-face-done',
        'household-assessments-approved',
        'relationships-recorded',
        'findings-recorded',
        'persons-confirmed',
        'overdue-reasons-approved',
        'delayed-closure-reason',
      ],
    },
    {
      action: 'approve-completion',
      from: ['completion-requested'],
      to: 'completed',
      approval: { approverRoles: ['investigation.case.approve'] },
    },
    {
      action: 'reject-completion',
      from: ['completion-requested'],
      to: 'open',
      roles: ['investigation.case.approve'],
    },
    { action: 'cancel', from: ['assigned', 'open'], to: 'cancelled', roles: ['intake.report.decide'] },
    {
      action: 'assign-appeal',
      from: ['completed'],
      to: 'appeal',
      roles: ['investigation.case.assign'],
      guards: ['appealable'],
    },
    { action: 'decide-appeal', from: ['appeal'], to: 'appeal-decided', roles: ['appeal.case.use'] },
    { action: 'expunge', from: ['completed', 'appeal-decided'], to: 'expunged', roles: ['appeal.case.use'] },
  ],
};

/** Supervisor approvals of case items: assessments, overdue reasons, pathway changes, service connections. */
export const CPS_IR_CASE_REQUEST: WorkflowDefinition = {
  key: 'cps-ir.case-request',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Waiting for supervisor' },
    { key: 'approved', label: 'Approved', terminal: true },
    { key: 'returned', label: 'Returned' },
  ],
  transitions: [
    { action: 'submit', from: ['draft', 'returned'], to: 'submitted', roles: ['investigation.case.use'] },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['investigation.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['investigation.case.approve'] },
  ],
};

export const CPS_IR_WORKFLOWS = [CPS_IR_REPORT, CPS_IR_INVESTIGATION, CPS_IR_CASE_REQUEST] as const;
