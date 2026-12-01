import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';

/**
 * Non-CPS Risk of Harm service case (workflow 3, model2.json flow `non-cps-risk-of-harm`) as product
 * defaults. A report whose only allegation is risk of harm is accepted as non-CPS and opens a service
 * case with no investigation and no finding. It shares the report, case record, contacts,
 * assessments, approval queue and timers with CPS-IR and CPS-AR.
 */
export const CPS_ROH_SERVICE_CASE: WorkflowDefinition = {
  key: 'cps-roh.service-case',
  version: 1,
  initial: 'assigned',
  states: [
    { key: 'assigned', label: 'Assigned, not yet accepted' },
    { key: 'open', label: 'Service case open' },
    { key: 'completion-requested', label: 'Closure requested' },
    { key: 'completed', label: 'Closed', terminal: true },
    { key: 'cancelled', label: 'Cancelled (intake overridden)', terminal: true },
  ],
  transitions: [
    { action: 'accept', from: ['assigned'], to: 'open', roles: ['investigation.case.use'] },
    {
      // Relationship of victim to maltreator is optional for closing a service case (FD 05).
      action: 'request-completion',
      from: ['open'],
      to: 'completion-requested',
      roles: ['investigation.case.use'],
      guards: ['assessments-decided', 'summary-recorded'],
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

/** Case closure checklist (model2.json `non-cps-risk-of-harm` stage "Case closure"). */
export const ROH_CLOSURE: FormDefinition = {
  key: 'cps-roh.closure',
  version: 1,
  sections: [
    {
      key: 'conditions',
      label: 'Risk conditions',
      fields: [
        { key: 'riskResolved', label: 'The risk conditions are resolved', type: 'checkbox' },
        { key: 'childSafe', label: 'The child is safe', type: 'checkbox' },
        {
          key: 'conditionsSummary',
          label: 'How the risk was reduced and what the family can rely on now',
          type: 'textarea',
          required: true,
        },
      ],
    },
    {
      key: 'services',
      label: 'Support plan and services',
      fields: [
        {
          key: 'servicesProvided',
          label: 'Services and resources the family was connected to',
          type: 'textarea',
          required: true,
        },
      ],
    },
  ],
};

/**
 * Which pathway a screened-in report may take (PR5). Risk of harm is only for reports whose every
 * allegation is risk of harm (FD 05 SDM note); any other allegation needs CPS-AR or CPS-IR.
 */
export const PATHWAY_ELIGIBILITY: DecisionTable = {
  key: 'cps.pathway-eligibility',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['pathway', 'onlyRiskOfHarm'],
  outputs: ['allowed', 'message'],
  rules: [
    {
      id: 'roh-needs-risk-of-harm-only',
      when: [{ eq: 'roh' }, { eq: false }],
      then: {
        allowed: false,
        message: 'Risk of harm is only for reports where every allegation is risk of harm. Choose IR or AR.',
      },
    },
    { id: 'allowed', when: [{ any: true }, { any: true }], then: { allowed: true, message: '' } },
  ],
};

export const CPS_ROH_WORKFLOWS = [CPS_ROH_SERVICE_CASE] as const;
export const CPS_ROH_RULES = [PATHWAY_ELIGIBILITY] as const;
export const CPS_ROH_FORMS = [ROH_CLOSURE] as const;
