/**
 * Person profile › Health sub-sections (spec C-2.5, part B §B9; increments 216–218, built for the
 * video 10 validation). One health record table (`person.health_record`) holds every sub-section:
 * the record's `type` says which kind it is, the shared columns hold the period, provider and
 * description, and `details.<kind>` holds the sub-section's own fields. The web draws each
 * sub-section's grid and form from these definitions, and the API checks a body against the same
 * definitions, so the two cannot drift. Coded values are keys of code tables (product defaults,
 * configurable); the definitions name the tables, never the values.
 */

/** How a field is entered and stored. */
export type HealthFieldKind =
  | 'text'
  | 'textarea'
  | 'date'
  | 'time'
  | 'code'
  | 'yes-no'
  | 'yes-no-unknown'
  | 'number'
  | 'bool'
  /** A document uploaded through the documents module (category `medical`, about this person). */
  | 'document';

/** A record column a field is stored in instead of `details.<kind>`. */
export type HealthColumn =
  'fromOn' | 'toOn' | 'provider' | 'description' | 'psychotropic' | 'afcarsCondition' | 'medicalCondition';

/** A condition on another field of the same form. */
export interface HealthFieldWhen {
  readonly field: string;
  readonly equals: string | boolean;
}

export interface HealthFieldDef {
  readonly key: string;
  readonly label: string;
  readonly kind: HealthFieldKind;
  /** The code table of a `code` field. */
  readonly table?: string;
  readonly required?: boolean;
  /** Required only when another answer has this value. */
  readonly requiredWhen?: HealthFieldWhen;
  /** Asked only when another answer has this value (otherwise not sent and not stored). */
  readonly shownWhen?: HealthFieldWhen;
  /** Stored in this record column (the others go in `details.<kind>`). */
  readonly column?: HealthColumn;
  /** A date that may be later than today (an appointment still to come). */
  readonly future?: boolean;
  readonly hint?: string;
}

/** A grid column: the header (the reference's words) and the field it shows. */
export interface HealthGridColumn {
  readonly header: string;
  /** A field key, or `updatedAt` (when the record last changed) or `ageAt` (age on `fromOn`). */
  readonly field: string;
}

export interface HealthSubsectionDef {
  /** The key of `details.<kind>` and of the sub-section in the sub-menu. */
  readonly kind: string;
  readonly label: string;
  /** A sprite icon name (the web checks it against the sprite). */
  readonly icon: string;
  /** The singular noun for buttons and messages ("examination"). */
  readonly item: string;
  /** The `health-record-type` a new record gets. */
  readonly type: string;
  /** The record types this sub-section lists (older records of these types appear too). */
  readonly types: readonly string[];
  /** Conditions are split: with an AFCARS disability category (Disabilities) or without (Conditions). */
  readonly match?: 'afcars' | 'no-afcars';
  /** A new record takes this type instead when the field has the value (reproductive → pregnancy). */
  readonly typeWhen?: HealthFieldWhen & { readonly type: string };
  readonly columns: readonly HealthGridColumn[];
  readonly fields: readonly HealthFieldDef[];
  /** Emphasised for children under 5 (spec C-2.5). */
  readonly under5?: boolean;
  /** One line under the heading. */
  readonly intro?: string;
}

/** The fields of `details.medication` that only the refill and change actions write. */
export const MEDICATION_SYSTEM_FIELDS = ['refills', 'changedFromId', 'changedToId', 'stopReason'] as const;

/** One refill of a medication (`details.medication.refills`). */
export interface MedicationRefill {
  readonly refilledOn: string;
  readonly quantity?: number | undefined;
  readonly pharmacy?: string | undefined;
  readonly note?: string | undefined;
}

/** A shown/required condition holds for these answers. */
export function healthWhenHolds(
  when: HealthFieldWhen | undefined,
  values: Readonly<Record<string, unknown>>,
): boolean {
  if (!when) return true;
  return values[when.field] === when.equals;
}

/** Whether a field is asked, given the other answers. */
export function healthFieldShown(f: HealthFieldDef, values: Readonly<Record<string, unknown>>): boolean {
  return healthWhenHolds(f.shownWhen, values);
}

/** Whether a field must be answered, given the other answers. */
export function healthFieldRequired(f: HealthFieldDef, values: Readonly<Record<string, unknown>>): boolean {
  if (!healthFieldShown(f, values)) return false;
  if (f.required) return true;
  return f.requiredWhen ? healthWhenHolds(f.requiredWhen, values) : false;
}

/** The record type a new record of this sub-section gets for these answers. */
export function healthTypeFor(def: HealthSubsectionDef, values: Readonly<Record<string, unknown>>): string {
  return def.typeWhen && healthWhenHolds(def.typeWhen, values) ? def.typeWhen.type : def.type;
}

/** A health record as the profile returns it (`type`, `afcarsCondition`, `details`, the columns). */
export type HealthRecordLike = Readonly<Record<string, unknown>>;

/** Whether a health record belongs to a sub-section (by type and, for conditions, the category). */
export function healthRecordIn(def: HealthSubsectionDef, r: HealthRecordLike): boolean {
  const type = r['type'];
  if (typeof type !== 'string' || !def.types.includes(type)) return false;
  const afcars = typeof r['afcarsCondition'] === 'string' && r['afcarsCondition'] !== '';
  if (def.match === 'afcars') return afcars;
  if (def.match === 'no-afcars') return !afcars;
  return true;
}

/** A record's answers for one sub-section: its columns and `details.<kind>` together. */
export function healthValues(
  def: HealthSubsectionDef,
  r: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const details = (r['details'] ?? {}) as Record<string, unknown>;
  const own = (details[def.kind] ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...own };
  for (const f of def.fields) if (f.column) out[f.key] = r[f.column] ?? null;
  return out;
}
