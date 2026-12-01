import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 242 (spec part B, B4): the removal form's new lists, its wording and its two rules, kept
 * beside removal-cjams.ts (which holds the lists B4 changed in place).
 */
const list = (
  key: string,
  label: string,
  values: readonly (readonly [string, string])[],
): CodeTableDefault => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

export const REMOVAL_B4_CODE_TABLES: readonly CodeTableDefault[] = [
  // Increment 242 (B4): "Reason for not making reasonable efforts*", the video's four options.
  list('no-efforts-reason', 'Reason for not making reasonable efforts', [
    ['aggravated-circumstances', 'Aggravated circumstances exists'],
    ['imminent-danger', 'Imminent danger exists'],
    ['safety-influences', 'Safety Influences exists and can not be controlled with an in-home safety plan'],
    [
      'youth-community-safety',
      'Youth and/or community safety influences exist and cannot be controlled by in-home safety plan',
    ],
  ]),
  // Increment 242 (B4): the disability band's diagnosed question, the video's two answers. AFCARS
  // 1355.44(b)(9)-(b)(10) reads the person's health records, which the band's Save writes.
  list('disability-diagnosed', 'Does the child have a diagnosed condition?', [
    ['select-disability', 'Select Disability'],
    ['none-apply', 'Exam or assessment conducted and none of the conditions apply'],
  ]),
  // Increment 242 (B4): the removal form's instructions, messages and confirmation, word for word from
  // the walkthrough video. An agency changes the words here, not in the screen.
  list('removal-form-text', 'Child removal form text', [
    [
      'circumstances-instruction',
      'Please review the following list of Circumstances at Removal and select ALL that apply to this child.',
    ],
    ['disability-instruction', 'Please answer all the questions below.'],
    [
      'disability-reset-confirm',
      "This action will reset all individual disabilities marked as 'Yes/Unknown' to 'No', Are you sure you want to proceed?",
    ],
    ['disabilities-saved', 'Disabilities Saved successfully'],
    ['required-field', 'Please fill required field'],
    ['sent', 'Child Removal Information sent to supervisor for approval'],
    ['approved', 'Child removal approved successfully'],
  ]),
];

/**
 * Increment 242 (B4, OOH-20; PR5): which reasonable-efforts answers ask "Reason for not making
 * reasonable efforts*" (code table `no-efforts-reason`). The form shows the question, and the API
 * requires it, only when a chosen answer's row says `reasonRequired`.
 */
export const REASONABLE_EFFORTS_REASON: DecisionTable = {
  key: 'casework.reasonable-efforts-reason',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['effort'],
  outputs: ['reasonRequired'],
  rules: [
    { id: 'emergent-no-efforts', when: [{ eq: 'emergent-no-efforts' }], then: { reasonRequired: true } },
    { id: 'other', when: [{ any: true }], then: { reasonRequired: false } },
  ],
};

/**
 * Increment 242 (B4; CLAUDE.md "rules are data"): the removal's legal custody, read from the child's
 * open Court › Legal custody record (custodian, code table `custodian-type`) instead of being asked
 * again on the removal form. A custodian the table does not name, and a removal saved before the
 * court record exists, take the `other` row (agency custody); the Removal Start Date Checklist still
 * blocks sending until the court record exists. PLACEHOLDER mapping for the agency to confirm.
 */
export const REMOVAL_LEGAL_CUSTODY: DecisionTable = {
  key: 'casework.removal-legal-custody',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['custodian'],
  outputs: ['legalCustody'],
  rules: [
    { id: 'agency', when: [{ eq: 'agency' }], then: { legalCustody: 'agency' } },
    { id: 'other-agency', when: [{ eq: 'other-agency' }], then: { legalCustody: 'other-agency' } },
    { id: 'parent', when: [{ eq: 'parent' }], then: { legalCustody: 'shared' } },
    { id: 'other', when: [{ any: true }], then: { legalCustody: 'agency' } },
  ],
};

export const REMOVAL_B4_RULES = [REASONABLE_EFFORTS_REASON, REMOVAL_LEGAL_CUSTODY] as const;
