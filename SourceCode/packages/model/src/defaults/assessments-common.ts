import type { FieldDefinition } from '@ccwis/engine-forms';

/**
 * Increment 147 (CPS-IR video v1 @43m38s, @50m46s, @51m58s, @54m44s): fields the CJAMS assessments
 * share. Values named `case.*` and `user.*` are supplied by the screen from the case it is on; the
 * date the assessment was initiated starts at now. Submission and approval date-times, and the
 * supervisor's signature, comments and reviewed date, belong to the assessment record (stamped and
 * entered on review), not to the worker's answers.
 */
export const prefilled = (key: string, label: string, prefill: string): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength: 200,
  prefill,
  readOnly: true,
});

export const initiatedNow = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'datetime',
  required: true,
  prefill: 'now',
  requiredMessage: `Please select ${label}.`,
});

/** The worker's part of the approval step: names prefilled, comments and the caseworker signature. */
export const APPROVAL_FIELDS: readonly FieldDefinition[] = [
  prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
  prefilled('workerName', 'Case Worker Name', 'user.name'),
  { key: 'caseworkerComments', label: 'Caseworker Comments', type: 'textarea', maxLength: 4000 },
  { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
];
