import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 174: the CJAMS Plan of Safe Care (regression suite "Risk of Harm" TC_001 r42-71; SEN
 * document "Plan of Safe Care"). Eight sections on one form: the date (today, not editable) and the
 * instructions; I the LDSS worker and each newborn (filled from the case), the substance types; II the
 * POSC team members; III each family member or client with the newborn's health needs and referrals;
 * IV other services; V a summary; VI additional comments; VII disclaimer and consent per member
 * (optional); VIII the service status decision, the worker's date and signature. It can be started
 * only once a substance-exposed newborn is on the case and a PADS assessment is approved
 * (casework.safe-care-settings). The option lists are not in the sources: SYN placeholders the agency
 * replaces (open question).
 */
const text = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'text',
  ...extra,
});

export const PLAN_OF_SAFE_CARE: FormDefinition = {
  key: 'casework.plan-of-safe-care',
  // v2 (increment 174): the CJAMS eight sections (v1, the product's condensed plan, is retired;
  // plans saved on it keep their form version). v3 (increment 183, SEN-30/SEN-34): the worker's
  // e-mail filled from the user directory and the newborn's address from the person record (both
  // editable); Section V shows the details entered in Sections I to IV.
  version: 3,
  sections: [
    {
      key: 'instructions',
      label: 'Plan of Safe Care',
      fields: [
        { key: 'planDate', label: 'Date', type: 'date', readOnly: true, prefill: 'today' },
        {
          key: 'instructionsText',
          label: 'Instructions',
          type: 'guidance',
          text: 'Complete one plan for the newborn(s) on this case with the family and the people who support them.',
          items: [
            'Section I is filled from the case and the user directory; add what is missing (phone, address) and tick the substance types.',
            'Sections II to IV list the team, each family member with the newborn health needs and referrals, and other services.',
            'Section V summarises the plan; Section VI holds any other comments.',
            'Section VII records consent for sharing, per member (optional).',
            'Section VIII records the service status decision; sign and send the plan to your supervisor.',
          ],
        },
      ],
    },
    {
      key: 'section-1',
      label: 'Section I: Local agency worker and newborn',
      fields: [
        text('workerName', "Local agency worker's name", { readOnly: true, prefill: 'posc.workerName' }),
        text('workerUnit', 'Unit', { readOnly: true, prefill: 'posc.workerUnit' }),
        { key: 'workerPhone', label: 'Phone No.', type: 'phone' },
        text('workerEmail', 'Email', { maxLength: 120, prefill: 'posc.workerEmail' }),
        {
          key: 'newborns',
          label: 'Newborns',
          type: 'grid',
          prefillRows: 'posc.newborns',
          columns: [
            text('name', 'Newborn full name', { readOnly: true }),
            { key: 'birthDate', label: 'Date of birth', type: 'date', readOnly: true },
            text('address', 'Address', { maxLength: 200 }),
          ],
        },
        {
          key: 'substanceTypes',
          label: 'Substance type',
          type: 'multiselect',
          codeTable: 'posc-substance-type',
        },
      ],
    },
    {
      key: 'section-2',
      label: 'Section II: Plan of Safe Care team',
      fields: [
        {
          key: 'team',
          label: 'Team members',
          type: 'grid',
          addLabel: 'Add New Member',
          columns: [
            { key: 'role', label: 'Role', type: 'select', required: true, codeTable: 'posc-team-role' },
            text('roleNameTitle', 'Role Name & Title', { required: true, maxLength: 120 }),
            text('contact', 'Contact', { maxLength: 60 }),
            text('email', 'Email', { maxLength: 120 }),
          ],
        },
      ],
    },
    {
      key: 'section-3',
      label: 'Section III: Family members and newborn health needs',
      fields: [
        {
          key: 'familyMembers',
          label: 'Family members and clients',
          type: 'grid',
          addLabel: 'Add New Member',
          minRows: 1,
          columns: [
            {
              key: 'member',
              label: 'Select Family Member / Client',
              type: 'select',
              required: true,
              optionsFrom: 'case.persons',
            },
            text('healthNeeds', 'Newborn Health Needs and Referrals', { required: true, maxLength: 2000 }),
          ],
        },
      ],
    },
    {
      key: 'section-4',
      label: 'Section IV: Other services',
      fields: [
        {
          key: 'otherServices',
          label: 'Other services',
          type: 'multiselect',
          codeTable: 'posc-other-service',
        },
      ],
    },
    {
      key: 'section-5',
      label: 'Section V: Summary',
      fields: [
        {
          key: 'summaryText',
          label: 'Summary',
          type: 'guidance',
          text: 'The details entered in Sections I to IV, the plan the family and the team agree to:',
          summaryOf: ['section-1', 'section-2', 'section-3', 'section-4'],
        },
      ],
    },
    {
      key: 'section-6',
      label: 'Section VI: Additional comments',
      fields: [
        {
          key: 'additionalComments',
          label: 'Additional Comments to Support Referrals for Plan of Safe Care',
          type: 'textarea',
          maxLength: 4000,
        },
      ],
    },
    {
      key: 'section-7',
      label: 'Section VII: Disclaimer and consent for sharing of POSC and other information',
      fields: [
        {
          key: 'consentText',
          label: 'Disclaimer',
          type: 'guidance',
          text: 'Information in this plan is shared only with the members who consent below and only for coordinating the services in this plan.',
        },
        {
          key: 'consents',
          label: 'Consent by member',
          type: 'grid',
          addLabel: 'Add New Member',
          columns: [
            { key: 'client', label: 'Client Name', type: 'select', optionsFrom: 'case.persons' },
            {
              key: 'consentRelease',
              label: 'Consent for Release information',
              type: 'select',
              codeTable: 'yes-no-unknown',
            },
            {
              key: 'backgroundInquiry',
              label: 'Background Inquiry',
              type: 'select',
              codeTable: 'yes-no-unknown',
            },
            {
              key: 'releaseSubstanceAssessment',
              label: 'Release of information of substance use Assessment',
              type: 'select',
              codeTable: 'yes-no-unknown',
            },
            text('reasonNotCompleted', 'Reason release of information not Completed', { maxLength: 500 }),
          ],
        },
      ],
    },
    {
      key: 'section-8',
      label: 'Section VIII: Service status decision',
      fields: [
        {
          key: 'serviceStatusDecision',
          label: 'Service Status Decision',
          type: 'select',
          required: true,
          codeTable: 'posc-service-status',
        },
        { key: 'workerDate', label: 'Local Agency Worker Date', type: 'date', required: true },
        { key: 'workerSignature', label: 'Local agency worker signature', type: 'signature', required: true },
      ],
    },
  ],
};

export const SAFE_CARE_PLAN: WorkflowDefinition = {
  key: 'casework.safe-care-plan',
  // v2 (increment 174, CJAMS): the PADS is an assessment on the case, checked before the plan
  // starts; a submitted plan reads "Review" (suite r70).
  version: 2,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Review' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved' },
    { key: 'superseded', label: 'Replaced by a newer plan', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: ['plan-recorded'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

/**
 * When a Plan of Safe Care can be started (SEN document: "only after a Substance Exposed Newborn
 * (SEN) child has been added to the case and a PADS assessment has been completed"):
 * `require-sen-child` (the child is flagged substance-exposed newborn), `pads-template` (the
 * case assessment template) and `pads-statuses` (the statuses that count as completed,
 * comma-separated; the suite approves the PADS before the plan).
 */
export const SAFE_CARE_SETTINGS: DecisionTable = {
  key: 'casework.safe-care-settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'require-sen-child', when: [{ eq: 'require-sen-child' }], then: { value: true } },
    { id: 'pads-template', when: [{ eq: 'pads-template' }], then: { value: 'pads' } },
    { id: 'pads-statuses', when: [{ eq: 'pads-statuses' }], then: { value: 'approved' } },
  ],
};

const placeholders = (key: string, label: string, noun: string): CodeTableDefault => ({
  key,
  label,
  values: ['a', 'b', 'c'].map((x) => ({
    key: `syn-${key.replace(/^posc-/, '')}-${x}`,
    label: `SYN ${noun} ${x.toUpperCase()} (placeholder)`,
  })),
});

export const POSC_CODE_TABLES: readonly CodeTableDefault[] = [
  placeholders('posc-substance-type', 'Plan of Safe Care substance type', 'substance type'),
  placeholders('posc-team-role', 'Plan of Safe Care team role', 'team role'),
  placeholders('posc-other-service', 'Plan of Safe Care other service', 'other service'),
  placeholders('posc-service-status', 'Plan of Safe Care service status decision', 'service status'),
];
