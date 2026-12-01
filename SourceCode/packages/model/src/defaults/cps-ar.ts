import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';

/**
 * CPS Alternative Response (workflow 2, model2.json flow `cps-ar`) shipped as product defaults.
 * AR shares the report, screening, case record, contacts, assessments, case requests and approval
 * queue with CPS-IR; what differs is configuration: the case workflow (no finding, no appeal), the
 * AR summary form, and the table that routes a screened-in report to its case workflow.
 */
export const CPS_AR_ASSESSMENT: WorkflowDefinition = {
  key: 'cps-ar.assessment',
  // v2: the summary guard is the generic 'summary-recorded' (the form comes from cps.case-workflow).
  // v3 (increment 90): everyone on the case confirmed before completion.
  version: 3,
  initial: 'assigned',
  states: [
    { key: 'assigned', label: 'Assigned, not yet accepted' },
    { key: 'open', label: 'Family assessment open' },
    { key: 'completion-requested', label: 'Completion requested' },
    { key: 'completed', label: 'Completed (no finding)', terminal: true },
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
        'summary-recorded',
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
  ],
};

/**
 * Which case workflow a screened-in report opens, by pathway (PR5). A pathway change approved on
 * the case moves the record to the other pathway's workflow. Agencies add pathways here.
 */
export const CASE_WORKFLOW: DecisionTable = {
  key: 'cps.case-workflow',
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['pathway'],
  // summaryForm: the record that closes the case instead of findings (empty for none);
  // faceToFace / closureTimer: whether the response and closure timers start when the case opens.
  outputs: ['workflowKey', 'caseLabel', 'summaryForm', 'summaryLabel', 'faceToFace', 'closureTimer'],
  rules: [
    {
      id: 'ir',
      when: [{ eq: 'ir' }],
      then: {
        workflowKey: 'cps-ir.investigation',
        caseLabel: 'Investigation',
        summaryForm: '',
        summaryLabel: '',
        faceToFace: true,
        closureTimer: true,
      },
    },
    {
      id: 'ar',
      when: [{ eq: 'ar' }],
      then: {
        workflowKey: 'cps-ar.assessment',
        caseLabel: 'Family assessment',
        summaryForm: 'cps-ar.summary',
        summaryLabel: 'AR summary',
        faceToFace: true,
        closureTimer: true,
      },
    },
    {
      id: 'roh',
      when: [{ eq: 'roh' }],
      then: {
        workflowKey: 'cps-roh.service-case',
        caseLabel: 'Risk of harm service case',
        summaryForm: 'cps-roh.closure',
        summaryLabel: 'Closure checklist',
        // The deep trace documents no response or closure deadline for risk-of-harm cases.
        faceToFace: false,
        closureTimer: false,
      },
    },
  ],
};

/** AR summary (model2.json `cps-ar` stage "AR summary"): narrative, referral and services. */
export const AR_SUMMARY: FormDefinition = {
  key: 'cps-ar.summary',
  version: 1,
  sections: [
    {
      key: 'narrative',
      label: 'What the family and others said',
      fields: [
        {
          key: 'explanations',
          label: 'Explanations from everyone involved, for each maltreatment type',
          type: 'textarea',
          required: true,
        },
      ],
    },
    {
      key: 'summary',
      label: 'Summary',
      fields: [
        {
          key: 'referralReason',
          label: 'Why the report was referred to AR',
          type: 'textarea',
          required: true,
        },
        {
          key: 'participants',
          label: 'Who took part in the assessment',
          type: 'textarea',
          required: true,
        },
      ],
    },
    {
      key: 'services',
      label: 'Services',
      fields: [
        {
          key: 'servicesNeeded',
          label: 'Family needs supportive services',
          type: 'checkbox',
        },
        {
          key: 'servicesDetail',
          label: 'Services recommended or provided, and referrals given',
          type: 'textarea',
          required: true,
        },
      ],
    },
  ],
};

export const CPS_AR_WORKFLOWS = [CPS_AR_ASSESSMENT] as const;
export const CPS_AR_RULES = [CASE_WORKFLOW] as const;
export const CPS_AR_FORMS = [AR_SUMMARY] as const;
