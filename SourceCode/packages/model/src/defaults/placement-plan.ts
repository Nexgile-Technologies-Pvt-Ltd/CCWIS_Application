import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Out-of-home placement plan (Minn. Stat. 260C.212 subd. 1; decision Q20-2; increment 28). A plan
 * separate from the service plan: completed within 30 days of placement, prepared with the parents
 * and signed. An agency whose state has no such plan sets `due-days` to 0.
 */
export const PLACEMENT_PLAN_SETTINGS: DecisionTable = {
  key: 'casework.placement-plan',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'due', when: [{ eq: 'due-days' }], then: { value: 30 } },
    // Each listed role must have signed or have a reason recorded before the plan is complete.
    { id: 'signatures', when: [{ eq: 'required-signatures' }], then: { value: 'parent,agency' } },
  ],
};

export const PLACEMENT_PLAN_FLOW: WorkflowDefinition = {
  key: 'casework.placement-plan',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'completed', label: 'Completed' },
    { key: 'superseded', label: 'Replaced by a newer plan', terminal: true },
  ],
  transitions: [
    {
      action: 'complete',
      from: ['draft'],
      to: 'completed',
      roles: ['casework.case.use'],
      guards: ['plan-recorded', 'signatures-recorded'],
    },
  ],
};

/** Content of the plan, condensed from 260C.212 subd. 1(c). */
export const PLACEMENT_PLAN_FORM: FormDefinition = {
  key: 'casework.placement-plan',
  version: 1,
  sections: [
    {
      key: 'placement',
      label: 'The placement',
      fields: [
        {
          key: 'placementDescription',
          label:
            'The foster home or facility, and how it is safe, the least restrictive and close to the parents',
          type: 'textarea',
          required: true,
        },
        { key: 'reasons', label: 'Why the child is in placement', type: 'textarea', required: true },
      ],
    },
    {
      key: 'services',
      label: 'Services',
      fields: [
        {
          key: 'parentServices',
          label: 'Services to the parents and what must change for the child to return home',
          type: 'textarea',
          required: true,
        },
        {
          key: 'childServices',
          label: "Services to meet the child's needs",
          type: 'textarea',
          required: true,
        },
        {
          key: 'visitation',
          label: 'Visits with parents, brothers and sisters, and relatives',
          type: 'textarea',
          required: true,
        },
      ],
    },
    {
      key: 'wellbeing',
      label: 'Education and health',
      fields: [
        { key: 'education', label: 'Education and school stability', type: 'textarea', required: true },
        { key: 'health', label: 'Health care, including mental health', type: 'textarea', required: true },
        {
          key: 'independentLiving',
          label: 'Independent living services (age 14 and older)',
          type: 'textarea',
        },
        {
          key: 'tribe',
          label: "Indian child: the tribe's involvement and placement preferences",
          type: 'textarea',
        },
      ],
    },
    {
      key: 'participation',
      label: 'Who took part',
      fields: [
        { key: 'parentsInvolved', label: 'The parents took part in preparing the plan', type: 'checkbox' },
        { key: 'childInvolved', label: 'The child took part, as appropriate for age', type: 'checkbox' },
        { key: 'submittedToCourt', label: 'The plan was submitted to the court', type: 'checkbox' },
      ],
    },
  ],
};

export const PLACEMENT_PLAN_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'plan-signatory',
    label: 'Signs the plan as',
    values: [
      { key: 'parent', label: 'Parent or guardian' },
      { key: 'guardian-ad-litem', label: 'Guardian ad litem' },
      { key: 'tribe', label: 'Tribal representative' },
      { key: 'agency', label: 'Agency' },
      { key: 'child', label: 'Child' },
      { key: 'foster-parent', label: 'Foster parent or facility' },
    ],
  },
];

export const PLACEMENT_PLAN_RULES = [PLACEMENT_PLAN_SETTINGS] as const;
export const PLACEMENT_PLAN_WORKFLOWS = [PLACEMENT_PLAN_FLOW] as const;
export const PLACEMENT_PLAN_FORMS = [PLACEMENT_PLAN_FORM] as const;
