import type { FieldDefinition, FieldValue } from '@ccwis/engine-forms';

/**
 * Increment 223: how the assessment PDF writes values — dates and times in the agency's time zone
 * (US style, as the web shows them), money from integer cents, code values as their labels, ratings
 * with their anchor, and masking: an SSN shows its last four digits, and a field tagged health or
 * income is withheld, unless the reader holds `person.sensitive.read` (as on the person profile).
 */
export type OptionLabel = (table: string, key: string) => string;

export interface ValueContext {
  readonly label: OptionLabel;
  /** The reader holds `person.sensitive.read`. */
  readonly reveal: boolean;
  readonly timeZone: string;
}

export const WITHHELD = 'Withheld (sensitive)';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** `2026-10-20` → `10/20/2026`. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const m = DATE.exec(value);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : value;
}

/** A stored instant (ISO) as the agency's local date and time, e.g. `10/20/2026, 2:30 PM`. */
export function formatInstant(value: string | Date | null | undefined, timeZone: string): string {
  if (!value) return '';
  const at = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(at.getTime())) return String(value);
  return at.toLocaleString('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** The agency's date of an instant, `YYYY-MM-DD` (a file name). */
export function isoDateIn(at: Date, timeZone: string): string {
  return at.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** A form's `YYYY-MM-DDTHH:mm` (already the agency's time) as `10/20/2026 2:30 PM`. */
function formatLocalDateTime(value: string): string {
  const m = LOCAL_DATETIME.exec(value);
  if (!m) return value;
  const hour = Number(m[4]);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${m[2]}/${m[3]}/${m[1]} ${h12}:${m[5]} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

export function maskSsn(value: string): string {
  const digits = value.replace(/\D/g, '');
  return `***-**-${digits.slice(-4)}`;
}

export function isEmptyValue(value: FieldValue | undefined): boolean {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
}

function optionWords(field: FieldDefinition, key: string, ctx: ValueContext): string {
  const table = field.codeTable ?? field.optionsFrom;
  return table ? ctx.label(table, key) : key;
}

/**
 * One answer (not a grid, checklist or signature) in words; '' when there is none. A sensitive
 * field is withheld and an SSN masked when the reader may not see them.
 */
export function answerText(field: FieldDefinition, value: FieldValue | undefined, ctx: ValueContext): string {
  if (isEmptyValue(value)) return '';
  if (!ctx.reveal && (field.sensitivity === 'health' || field.sensitivity === 'income')) return WITHHELD;
  if (field.type === 'ssn' && typeof value === 'string') return ctx.reveal ? value : maskSsn(value);
  if (field.type === 'rating') {
    const anchor = field.scale?.anchors.find((a) => a.value === value);
    if (!anchor) return String(value);
    return field.scale?.showValues ? `${anchor.value} - ${anchor.label}` : anchor.label;
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value))
    return value
      .filter((v): v is string => typeof v === 'string')
      .map((v) => optionWords(field, v, ctx))
      .join(', ');
  if (field.type === 'currency' && typeof value === 'number') return formatCents(value);
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return '';
  if (field.type === 'date') return formatDate(value);
  if (field.type === 'datetime') return formatLocalDateTime(value);
  if (['select', 'radio', 'decision'].includes(field.type) || field.optionsFrom)
    return optionWords(field, value, ctx);
  return value;
}

/** A drawn signature stored as an image data URL. */
export function isImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/(png|jpe?g);base64,/.test(value);
}
