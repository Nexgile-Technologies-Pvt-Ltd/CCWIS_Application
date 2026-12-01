import type { FieldDefinition, FieldValue, FormResponse, OptionResolver, VisibleWhen } from './types.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const PHONE = /^\+?[0-9 ().-]{7,20}$/;
const SSN = /^\d{3}-?\d{2}-?\d{4}$/;
const PNG = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
/** A drawn signature is a PNG data URL of at most this many characters (as the e-signature module). */
export const SIGNATURE_MAX = 200_000;

export function isEmpty(value: FieldValue | undefined): boolean {
  return (
    value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)
  );
}

export function visibleBy(when: VisibleWhen | undefined, response: FormResponse): boolean {
  if (!when) return true;
  if ('anyOf' in when) return when.anyOf.some((k) => response[k] === when.equals);
  // Increment 203: combined conditions, a list of values and a numeric range.
  if ('all' in when) return when.all.every((c) => visibleBy(c, response));
  if ('any' in when) return when.any.some((c) => visibleBy(c, response));
  const value = response[when.field];
  if ('in' in when)
    return (
      (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') &&
      when.in.includes(value)
    );
  if ('between' in when)
    return typeof value === 'number' && value >= when.between[0] && value <= when.between[1];
  // Increment 181: a one-value multi-select stored before the fix may still be a plain string.
  if ('includes' in when)
    return Array.isArray(value)
      ? (value as readonly unknown[]).includes(when.includes)
      : value === when.includes;
  return value === when.equals;
}

/**
 * Increment 203: whether a field needs an answer now — `required`, or its `requiredWhen` condition
 * holds for the answers (the form's, or a grid row's or repeating entry's).
 */
export function isRequired(field: FieldDefinition, answers: FormResponse): boolean {
  return !!field.required || (!!field.requiredWhen && visibleBy(field.requiredWhen, answers));
}

/** Where a choice field's options come from: its code table, or (increment 147) the record's people. */
export function optionTable(field: FieldDefinition): string | undefined {
  return field.codeTable ?? field.optionsFrom;
}

/** What is wrong with a value of the field's type, or null. */
export function typeError(field: FieldDefinition, value: FieldValue, options: OptionResolver): string | null {
  switch (field.type) {
    case 'number':
    case 'currency':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number';
      if (field.type === 'currency' && !Number.isInteger(value)) return 'must be whole cents';
      if (field.min !== undefined && value < field.min) return `must be at least ${field.min}`;
      if (field.max !== undefined && value > field.max) return `must be at most ${field.max}`;
      return null;
    case 'date':
      return typeof value === 'string' && DATE.test(value) ? null : 'must be a date (YYYY-MM-DD)';
    case 'datetime':
      return typeof value === 'string' && DATETIME.test(value)
        ? null
        : 'must be a date and time (YYYY-MM-DDTHH:mm)';
    case 'phone':
      return typeof value === 'string' && PHONE.test(value) ? null : 'must be a phone number';
    case 'ssn':
      return typeof value === 'string' && SSN.test(value) ? null : 'must be a 9-digit SSN';
    case 'checkbox':
      return typeof value === 'boolean' ? null : 'must be checked or unchecked';
    case 'signature':
      return typeof value === 'string' &&
        value.length <= (field.maxLength ?? SIGNATURE_MAX) &&
        PNG.test(value)
        ? null
        : 'must be a signature drawn on the pad';
    case 'multiselect': {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))
        return 'must be a list of options';
      const picked = value as readonly string[];
      const table = optionTable(field);
      const allowed = table ? options(table) : null;
      return allowed && picked.some((v) => !allowed.includes(v))
        ? 'includes a value that is not allowed'
        : null;
    }
    case 'select':
    case 'radio': {
      const table = optionTable(field);
      return table && !options(table).includes(String(value)) ? 'is not an allowed value' : null;
    }
    case 'rating':
      return typeof value === 'number' && (field.scale?.anchors ?? []).some((a) => a.value === value)
        ? null
        : 'is not a point on the scale';
    case 'decision':
      return typeof value === 'string' && (field.decision?.manual ?? []).includes(value)
        ? null
        : 'is not a choice the worker can make';
    default:
      if (typeof value !== 'string') return 'must be text';
      return field.maxLength !== undefined && value.length > field.maxLength
        ? `must be at most ${field.maxLength} characters`
        : null;
  }
}
