import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 180 (fidelity audit ICPC-5, ICPC-8, ICPC-21; M2 `mn-icpc-request`, `icpc-closure`;
 * CJAMS silent beyond the RFS type): priority requests under ICPC Regulation No. 7 with Form 101,
 * and the Form 100B placement status and closure. Product defaults, from the Association of
 * Administrators of the ICPC's Regulation No. 7 (priority placement), to be confirmed against the
 * current text (open question):
 * - `priority-placement-types`: the placement types a priority request may be for (a parent; a
 *   relative: stepparent, grandparent, adult aunt or uncle, adult sibling; the guardian);
 * - `priority-submit-business-days` 3: the sending agency sends the request to its compact
 *   administrator within 3 business days of the court's order;
 * - `priority-send-business-days` 2: the compact administrator sends it on within 2 business days;
 * - `priority-decision-business-days` 20: the receiving state decides within 20 business days;
 * - `priority-documents`: the documents a priority request adds to the checklist (Form 101);
 * - `closure-reason-from`: the statuses whose closure records a Form 100B closure reason (a
 *   placement the receiving state approved).
 */
export const ICPC_PRIORITY_CLOSURE: DecisionTable = {
  key: 'icpc.priority-closure',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    {
      id: 'priority-placement-types',
      when: [{ eq: 'priority-placement-types' }],
      then: { value: 'parent,relative' },
    },
    {
      id: 'priority-submit-business-days',
      when: [{ eq: 'priority-submit-business-days' }],
      then: { value: 3 },
    },
    { id: 'priority-send-business-days', when: [{ eq: 'priority-send-business-days' }], then: { value: 2 } },
    {
      id: 'priority-decision-business-days',
      when: [{ eq: 'priority-decision-business-days' }],
      then: { value: 20 },
    },
    { id: 'priority-documents', when: [{ eq: 'priority-documents' }], then: { value: 'form-101' } },
    { id: 'closure-reason-from', when: [{ eq: 'closure-reason-from' }], then: { value: 'approved' } },
  ],
};

export const ICPC_PRIORITY_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'icpc-priority-reason',
    label: 'Why the court found the placement a priority (ICPC Regulation No. 7)',
    values: [
      {
        key: 'unexpected-dependency',
        label: 'Unexpected dependency: sudden incarceration, incapacity or death of a parent or guardian',
      },
      { key: 'young-child', label: 'The child is four or younger (with older siblings placed together)' },
      { key: 'emergency-placement', label: 'The child is in an emergency placement' },
      {
        key: 'substantial-relationship',
        label: 'The child has a substantial relationship with the resource',
      },
    ],
  },
  {
    key: 'icpc-placement-status',
    label: 'Placement status (ICPC-100B)',
    values: [
      { key: 'placed', label: 'Placement made' },
      { key: 'changed', label: 'Placement changed' },
      { key: 'terminated', label: 'Placement ended' },
    ],
  },
  {
    key: 'icpc-closure-reason',
    label: 'Why interstate supervision ended (ICPC-100B)',
    values: [
      { key: 'adoption-finalized', label: 'Adoption finalized' },
      { key: 'custody-returned', label: 'Legal custody returned to the parent' },
      { key: 'age-of-majority', label: 'The child reached the age of majority' },
      { key: 'other', label: 'Other' },
    ],
  },
];
