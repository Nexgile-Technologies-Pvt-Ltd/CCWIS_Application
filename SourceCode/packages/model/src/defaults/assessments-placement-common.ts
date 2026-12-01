import type { FieldCondition, FieldDefinition } from '@ccwis/engine-forms';

/**
 * Increments 209–210 (docs/briefs/instruments/209.md, 210.md): field helpers the placement
 * instruments share — the facilitated meeting referral, the placement request, the home health and
 * safety report and the placement entry and exit notice. Wording is the reference videos' (owner
 * decision Q5), kept as data an agency replaces.
 */

type Extra = Partial<FieldDefinition>;

export const YES = { eq: true } as const;
export const ANY = { any: true } as const;
export const REQUIRED = 'Please select a value';

export const onYes = (field: string): FieldCondition => ({ field, equals: 'yes' });
export const onNo = (field: string): FieldCondition => ({ field, equals: 'no' });
export const ticked = (field: string): FieldCondition => ({ field, equals: true });

export const text = (key: string, label: string, extra: Extra = {}): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength: 200,
  ...extra,
});

export const area = (key: string, label: string, extra: Extra = {}): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 4000,
  ...extra,
});

/** A required text area (the video's star). */
export const areaReq = (key: string, label: string, extra: Extra = {}): FieldDefinition =>
  area(key, label, {
    required: true,
    requiredMessage: `Please enter ${label.replace(/[:*]+$/, '')}`,
    ...extra,
  });

export const check = (key: string, label: string, extra: Extra = {}): FieldDefinition => ({
  key,
  label,
  type: 'checkbox',
  ...extra,
});

export const date = (key: string, label: string, extra: Extra = {}): FieldDefinition => ({
  key,
  label,
  type: 'date',
  ...extra,
});

export const yesNo = (key: string, label: string, extra: Extra = {}): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  ...extra,
});

export const yesNoReq = (key: string, label: string, extra: Extra = {}): FieldDefinition =>
  yesNo(key, label, { required: true, requiredMessage: REQUIRED, ...extra });

export const select = (
  key: string,
  label: string,
  codeTable: string,
  extra: Extra = {},
): FieldDefinition => ({
  key,
  label,
  type: 'select',
  codeTable,
  ...extra,
});

export const radio = (key: string, label: string, codeTable: string, extra: Extra = {}): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable,
  ...extra,
});

/** A heading or static text on the form (no answer). */
export const note = (key: string, label: string, body?: string, extra: Extra = {}): FieldDefinition => ({
  key,
  label,
  type: 'guidance',
  ...(body ? { text: body } : {}),
  ...extra,
});

/** A pre-filled value the worker may change (e.g. the staff phone). */
export const filledFrom = (key: string, label: string, prefill: string, extra: Extra = {}): FieldDefinition =>
  text(key, label, { prefill, ...extra });

/** A person picker column (the case's people or children). */
export const personColumn = (
  key: string,
  label: string,
  people: 'case.persons' | 'case.children',
  extra: Extra = {},
): FieldDefinition => ({ key, label, type: 'select', optionsFrom: people, ...extra });

/** A grid column filled from an attribute of the person picked in `column` (204 context). */
export const fromPerson = (
  key: string,
  label: string,
  column: string,
  attribute: string,
  editable = false,
): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength: 300,
  fillFrom: { column, attribute, ...(editable ? { editable: true } : {}) },
});

/** A read-only grid column (a pre-filled row's value). */
export const shown = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength: 300,
  readOnly: true,
});

/** A Y/N cell of a grid (a select: grid cells hold one value). */
export const yesNoCell = (key: string, label: string, extra: Extra = {}): FieldDefinition =>
  select(key, label, 'yes-no', extra);

/** The worker's "Submit For Approval" choice (Not Reviewed / Review). */
export const submitForApproval = (extra: Extra = {}): FieldDefinition =>
  radio('submitForApproval', 'Submit For Approval', 'assessment-submit-review', extra);
