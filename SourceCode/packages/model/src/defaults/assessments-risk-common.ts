import type { Condition } from '@ccwis/engine-rules';
import type { FieldDefinition } from '@ccwis/engine-forms';

/**
 * Increment 211: the parts the family risk assessment (211a) and the family risk reassessment (211b)
 * share — the answer helpers, the four policy overrides and the overrides guidance — in the wording
 * of the reference videos (owner decision Q5, 2026-11-04: the video wording is the default, kept as
 * data an agency replaces). Imports are type-only so a test can load the definitions directly.
 */

export const ANY: Condition = { any: true };
export const YES: Condition = { eq: true };
export const NO: Condition = { eq: false };
export const SELECT = 'Please select a value';

/** The risk levels, lowest first (code table `risk-level`). */
export const RISK_LEVELS = ['low', 'moderate', 'high', 'very-high'] as const;

export const yesNo = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
  requiredMessage: SELECT,
  ...extra,
});

export const radio = (
  key: string,
  label: string,
  codeTable: string,
  extra: Partial<FieldDefinition> = {},
): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable,
  required: true,
  requiredMessage: SELECT,
  ...extra,
});

/** A select-all question; at least one option (each list has its "None of the above"). */
export const selectAll = (key: string, label: string, codeTable: string): FieldDefinition => ({
  key,
  label: `${label} (select all that apply)`,
  type: 'multiselect',
  codeTable,
  required: true,
  requiredMessage: 'Please select at least one',
});

export const guidance = (key: string, label: string, text?: string): FieldDefinition => ({
  key,
  label,
  type: 'guidance',
  ...(text ? { text } : {}),
});

/** The overrides guidance; the reassessment's discretionary override also lowers a level. */
export const overridesText = (lower: boolean) =>
  'The worker may determine that policy or discretionary overrides are applicable to the family, which will ' +
  'result in a change in the overall risk level. If there is a policy override, select the appropriate ' +
  'override; the risk level will become very high. If there is a discretionary override, the risk level will ' +
  `${lower ? 'increase or decrease by one level' : 'increase one level'}, and a reason must be entered in the ` +
  'space provided. If there are no overrides, select "No overrides apply"; the risk level will remain the same.';

/** The four policy overrides (each Yes/No; any Yes makes the final risk level Very High). */
export const POLICY_OVERRIDE_KEYS = ['po1', 'po2', 'po3', 'po4'] as const;
export const POLICY_OVERRIDES: readonly FieldDefinition[] = [
  guidance(
    'policyText',
    'Policy overrides',
    'Select "yes" if the condition applies. If any condition applies, the final risk level is very high.',
  ),
  yesNo('po1', '1. Sexual abuse case and the alleged maltreator is likely to have access to the child.'),
  yesNo('po2', '2. Non-accidental injury to a child younger than 3 years.'),
  yesNo('po3', '3. Severe non-accidental injury.'),
  yesNo('po4', '4. Caregiver action or inaction resulted in death of a child due to abuse or neglect.'),
];

/** The discretionary override reason, shown and required when the override is Yes. */
export const discretionaryReason = (key = 'discretionaryReason'): FieldDefinition => ({
  key,
  label: 'Reason',
  type: 'textarea',
  maxLength: 2000,
  visibleWhen: { field: 'discretionary', equals: 'yes' },
  requiredWhen: { field: 'discretionary', equals: 'yes' },
  requiredMessage: 'Please enter the reason for the discretionary override',
});

/** The scored risk level as a points table row: an item's answer is worth these points. */
export const points = <T extends Record<string, number>>(item: string, answer: string, then: T) => ({
  id: `${item}-${answer}`,
  when: [{ eq: item }, { eq: answer }],
  then,
});
