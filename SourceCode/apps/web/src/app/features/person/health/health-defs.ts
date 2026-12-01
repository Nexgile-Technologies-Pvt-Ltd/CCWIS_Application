import {
  HEALTH_SUBSECTIONS,
  type HealthFieldDef,
  healthRecordIn,
  type HealthSubsectionDef,
  healthValues,
} from '@ccwis/contracts';
import { type IconName, isIconName } from '@ccwis/design/menu';
import type { ProfileSection, SectionItem } from '../../../core/api/person-types';

/**
 * Person profile › Health (spec C-2.5, part B §B9; increments 216–218, built for the video 10
 * validation): the sub-menu in the reference's order and the pure helpers its grids, forms and the
 * Person Health Summary share. The sub-section fields and grid columns are `@ccwis/contracts`
 * HEALTH_SUBSECTIONS (the API checks bodies against the same definitions).
 */
export interface HealthMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  /** A generic sub-section (a HEALTH_SUBSECTIONS kind); the others have their own component. */
  readonly def?: HealthSubsectionDef;
}

const icon = (name: string): IconName => {
  if (!isIconName(name)) throw new Error(`Health sub-section icon ${name} is not in the sprite`);
  return name;
};
const generic = (kind: string): HealthMenuItem => {
  const def = HEALTH_SUBSECTIONS.find((d) => d.kind === kind);
  if (!def) throw new Error(`No health sub-section ${kind}`);
  return { id: kind, label: def.label, icon: icon(def.icon), def };
};

/** B9's sub-menu, in order. */
export const HEALTH_MENU: readonly HealthMenuItem[] = [
  { id: 'summary', label: 'Person Health Summary', icon: 'assessment' },
  generic('examination'),
  generic('birth'),
  generic('reproductive'),
  { id: 'hospitalization', label: 'Hospitalization', icon: 'local_hospital' },
  generic('immunization'),
  generic('behavioral'),
  generic('disabilities'),
  generic('familyHistory'),
  generic('feeding'),
  generic('insurance'),
  generic('conditions'),
  generic('medication'),
  generic('provider'),
  generic('mobility'),
  generic('sleeping'),
  generic('elimination'),
  { id: 'passport', label: 'Health Passport', icon: 'identification' },
];

/** The code tables every generic sub-section reads. */
export const HEALTH_CODE_TABLES: readonly string[] = [
  ...new Set(
    HEALTH_SUBSECTIONS.flatMap((d) => d.fields.flatMap((f) => (f.table ? [f.table] : []))).concat([
      'vaccine-schedule',
      'medication-stop-reason',
      'health-record-type',
    ]),
  ),
];

/** One grid row: the record and its answers (columns and details together). */
export interface HealthRow {
  readonly id: string;
  readonly version: number;
  readonly item: SectionItem;
  readonly values: Readonly<Record<string, unknown>>;
  readonly fromOn: string | null;
  readonly toOn: string | null;
  readonly updatedAt: string | null;
  readonly description: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** The records of one sub-section, newest first (by start date, then last change). */
export function healthRows(def: HealthSubsectionDef, section: ProfileSection | undefined): HealthRow[] {
  if (!section || section.restricted) return [];
  return section.items
    .filter((i) => healthRecordIn(def, i))
    .map((item) => ({
      id: item.id,
      version: item.version,
      item,
      values: healthValues(def, item as unknown as Record<string, unknown>),
      fromOn: str(item['fromOn']),
      toOn: str(item['toOn']),
      updatedAt: str(item['updatedAt']),
      description: String(item['description'] ?? ''),
    }))
    .sort(
      (a, b) =>
        (b.fromOn ?? '').localeCompare(a.fromOn ?? '') ||
        (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
    );
}

/** Whole years and months between a birth date and a day ("2 years 3 months", "5 months"). */
export function ageOn(birthDate: string | null | undefined, on: string | null | undefined): string {
  if (!birthDate || !on || on < birthDate) return '—';
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  let months = (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0);
  if (months < 0) months = 0;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest} month${rest === 1 ? '' : 's'}`;
  return rest
    ? `${years} year${years === 1 ? '' : 's'} ${rest} month${rest === 1 ? '' : 's'}`
    : `${years} year${years === 1 ? '' : 's'}`;
}

/** Age in whole years on a day (for the under-5 emphasis). */
export function yearsOld(birthDate: string | null | undefined, today: string): number | null {
  if (!birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

export type Label = (table: string, key: string) => string;

const shortDay = (v: string) => {
  const [y, m, d] = v.split('-');
  return y && m && d ? `${m}/${d}/${y}` : v;
};

/** A field's value as text (code labels, Yes/No, dates as MM/DD/YYYY). */
export function shown(f: HealthFieldDef | undefined, v: unknown, label: Label): string {
  if (v === null || v === undefined || v === '') return '—';
  if (!f) return String(v);
  switch (f.kind) {
    case 'code':
      return label(f.table ?? '', String(v));
    case 'yes-no':
    case 'yes-no-unknown':
      return v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v === 'unknown' ? 'Unknown' : String(v);
    case 'bool':
      return v === true ? 'Yes' : 'No';
    case 'date':
      return shortDay(String(v));
    case 'document':
      return 'Uploaded';
    default:
      return String(v);
  }
}

/** The text of one grid cell (`updatedAt` and `ageAt` are worked out from the record). */
export function cell(
  def: HealthSubsectionDef,
  row: HealthRow,
  field: string,
  label: Label,
  birthDate: string | null,
): string {
  if (field === 'updatedAt') return row.updatedAt ? shortDay(row.updatedAt.slice(0, 10)) : '—';
  if (field === 'ageAt') return ageOn(birthDate, row.fromOn);
  const f = def.fields.find((x) => x.key === field);
  const v = row.values[field];
  // A record from before the sub-sections (the generic Health form) shows its description first.
  if ((v === null || v === undefined || v === '') && field === def.columns[0]?.field)
    return row.description || '—';
  return shown(f, v, label);
}

/** The summary's date filter: records whose period touches the range (undated records always show). */
export function inRange(
  row: { fromOn: string | null; toOn: string | null },
  from: string,
  to: string,
): boolean {
  if (!row.fromOn && !row.toOn) return true;
  const start = row.fromOn ?? row.toOn ?? '';
  const end = row.toOn ?? '9999-12-31';
  if (from && end < from) return false;
  if (to && start > to) return false;
  return true;
}

/** The summary's search: every shown cell of the row, case-insensitive. */
export function matches(cells: readonly string[], q: string): boolean {
  const s = q.trim().toLowerCase();
  return !s || cells.some((c) => c.toLowerCase().includes(s));
}

/** Whether a psychotropic medication lacks its consent upload (a rail alert). */
export function missingConsent(section: ProfileSection | undefined): number {
  const def = HEALTH_SUBSECTIONS.find((d) => d.kind === 'medication');
  if (!def) return 0;
  return healthRows(def, section).filter(
    (r) => !r.toOn && r.values['psychotropic'] === true && !r.values['consentDocumentId'],
  ).length;
}

/** Exams whose next appointment date has passed with no later exam of the same nature (a rail alert). */
export function examsPastDue(section: ProfileSection | undefined, today: string): HealthRow[] {
  const def = HEALTH_SUBSECTIONS.find((d) => d.kind === 'examination');
  if (!def) return [];
  const rows = healthRows(def, section);
  return rows.filter((r) => {
    const next = str(r.values['nextAppointmentOn']);
    if (!next || next >= today) return false;
    const nature = r.values['natureOfExam'];
    return !rows.some((o) => o !== r && o.values['natureOfExam'] === nature && (o.fromOn ?? '') >= next);
  });
}
