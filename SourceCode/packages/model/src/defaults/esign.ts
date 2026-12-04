import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Native e-signature (Minnesota RFP flow `mn-wf-esignature`; increment 69; D-1, D-3). The family
 * worker prepares an envelope for one fixed document and one child (FR8.33), with signers in order;
 * signatures are captured in person with an identity check and an attestation (FR1.29), typed or
 * drawn; when all have signed the supervisor executes it from the approvals queue; a refused
 * execution voids it. Every signature checks the document's hash.
 */
export const ESIGN_ENVELOPE: WorkflowDefinition = {
  key: 'esign.envelope',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Being prepared' },
    { key: 'out-for-signature', label: 'Out for signature' },
    { key: 'signed', label: 'Signed; waiting for the supervisor' },
    { key: 'executed', label: 'Executed', terminal: true },
    { key: 'voided', label: 'Voided', terminal: true },
  ],
  transitions: [
    { action: 'send', from: ['draft'], to: 'out-for-signature', roles: ['esign.envelope.use'] },
    { action: 'complete', from: ['out-for-signature'], to: 'signed', roles: ['esign.envelope.use'] },
    {
      action: 'execute',
      from: ['signed'],
      to: 'executed',
      approval: { approverRoles: ['esign.envelope.execute'] },
    },
    { action: 'refuse', from: ['signed'], to: 'voided', roles: ['esign.envelope.execute'] },
    {
      action: 'void',
      from: ['draft', 'out-for-signature', 'signed'],
      to: 'voided',
      roles: ['esign.envelope.use'],
    },
  ],
};

/**
 * Agency settings (increment 69): how often a reminder falls due while signatures are outstanding,
 * and which signature methods are accepted (D-3: typed and drawn; an agency may require drawn).
 */
export const ESIGN_SETTINGS: DecisionTable = {
  key: 'esign.settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'reminder-days', when: [{ eq: 'reminder-days' }], then: { value: 7 } },
    { id: 'methods', when: [{ eq: 'methods' }], then: { value: 'typed,drawn' } },
  ],
};

export const ESIGN_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'document-category',
    label: 'Document category',
    values: [
      { key: 'case-records', label: 'Case records' },
      { key: 'signed-agreements', label: 'Signed agreements and plans' },
      { key: 'court', label: 'Court documents' },
      { key: 'medical', label: 'Medical records' },
      { key: 'education', label: 'Education records' },
      // Increment 214 (Q10): person photos, restricted to roles granted the category.
      { key: 'person-photo', label: 'Person photos' },
      // Increment 238 (part B13): a purchase authorization's invoices and receipts.
      { key: 'purchase-invoices', label: 'Purchase Authorization/Invoice/Receipts' },
      // CCWIS Field mobile app (technical documentation §11.2, §11.6; C7, C8): injury photos and body
      // diagram PDFs, restricted: no product role holds the category until decision D12 is made.
      { key: 'injury-media', label: 'Injury photos and body diagrams' },
    ],
  },
  {
    key: 'signer-role',
    label: 'Who signs',
    values: [
      { key: 'parent', label: 'Parent' },
      { key: 'youth', label: 'Youth' },
      { key: 'caregiver', label: 'Caregiver or foster parent' },
      { key: 'worker', label: 'Caseworker' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'signature-delivery',
    label: 'How the signer signs',
    values: [
      { key: 'in-person', label: 'In person with the worker' },
      { key: 'portal', label: 'Through the portal' },
      { key: 'email', label: 'By email link' },
    ],
  },
  {
    key: 'signature-identity-check',
    label: 'How the signer was identified',
    values: [
      { key: 'photo-id', label: 'Photo identification' },
      { key: 'known-to-worker', label: 'Known to the worker' },
      { key: 'portal-login', label: 'Portal sign-in' },
      { key: 'one-time-code', label: 'One-time code' },
    ],
  },
];

/** Increment 69: e-signature and document permissions for the casework roles. */
export const ESIGN_WORKER_GRANTS: readonly [string, 'read' | 'use'][] = [
  ['esign.envelope.read', 'read'],
  ['esign.envelope.use', 'use'],
  ['documents.document.read', 'read'],
  ['documents.document.upload', 'use'],
  ['documents.category-case-records.access', 'use'],
  ['documents.category-signed-agreements.access', 'use'],
  // Increment 155 (CJAMS Education quarterly report cards): education records on a person.
  ['documents.category-education.access', 'use'],
  // Increment 214 (Q10): person photos (restricted category; shown on the profile and person cards).
  ['documents.category-person-photo.access', 'use'],
];
export const ESIGN_SUPERVISOR_GRANTS: readonly [string, 'read' | 'use'][] = [
  ['esign.envelope.read', 'read'],
  ['esign.envelope.execute', 'use'],
  ['documents.document.read', 'read'],
  ['documents.category-case-records.access', 'use'],
  ['documents.category-signed-agreements.access', 'use'],
  // Increment 155 (CJAMS Education quarterly report cards): education records on a person.
  ['documents.category-education.access', 'use'],
  // Increment 214 (Q10): person photos (restricted category; shown on the profile and person cards).
  ['documents.category-person-photo.access', 'use'],
];

export const ESIGN_WORKFLOWS = [ESIGN_ENVELOPE] as const;
export const ESIGN_RULES = [ESIGN_SETTINGS] as const;
