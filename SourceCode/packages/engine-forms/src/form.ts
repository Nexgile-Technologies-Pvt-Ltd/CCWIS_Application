import type { ErrorDetail } from '@ccwis/contracts';
import { validateChecklist } from './checklist.js';
import { validateGrid } from './grid.js';
import { formFields } from './repeat.js';
import type { FieldDefinition, FieldValue, FormDefinition, FormResponse, OptionResolver } from './types.js';
import { isEmpty, isRequired, typeError, visibleBy } from './values.js';

export type * from './types.js';

export function isVisible(field: FieldDefinition, response: FormResponse): boolean {
  return visibleBy(field.visibleWhen, response);
}

/**
 * Returns field-keyed errors; an empty array means the response is valid for this definition version.
 * Increment 203: a repeating section is checked as a grid of its entries, a checklist per document,
 * and a field with `requiredWhen` is required while its condition holds.
 */
export function validateResponse(
  def: FormDefinition,
  response: FormResponse,
  options: OptionResolver = () => [],
): ErrorDetail[] {
  const errors: ErrorDetail[] = [];
  for (const field of formFields(def)) {
    if (field.type === 'guidance' || !isVisible(field, response)) continue;
    if (field.type === 'grid') {
      errors.push(...validateGrid(field, response, options));
      continue;
    }
    if (field.type === 'checklist') {
      errors.push(...validateChecklist(field, response));
      continue;
    }
    const value = response[field.key];
    // Demo validation, video 9: a required checkbox must be ticked; `requiredUnless` names the other
    // boxes of its group ("at least one of these").
    if (isEmpty(value) || (field.type === 'checkbox' && value === false)) {
      if (isRequired(field, response) && !(field.requiredUnless ?? []).some((k) => response[k] === true))
        errors.push({
          field: field.key,
          code: 'REQUIRED',
          message: field.requiredMessage ?? `${field.label} is required`,
        });
      continue;
    }
    const problem = typeError(field, value as FieldValue, options);
    if (problem) errors.push({ field: field.key, code: 'INVALID', message: `${field.label} ${problem}` });
  }
  return errors;
}
