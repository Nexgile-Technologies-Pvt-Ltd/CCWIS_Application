import type {
  HealthDetails,
  HospitalizationDetails,
  PersonProfile,
  ProfileSection,
  SectionItem,
} from '../../../core/api/person-types';

/**
 * Increment 230 (OOH-D-46): the Health › Hospitalization grid's rows, from the profile's health
 * section. A record of type `hospitalization` with structured details shows them; one recorded
 * before 230 (free text only) shows its period and provider, so earlier stays still appear.
 */
export interface HospitalizationRow {
  readonly id: string;
  readonly erVisitOn: string | null;
  readonly admittedOn: string | null;
  readonly hospitalName: string;
  readonly hospitalizationType: string | null;
  /** 'yes' | 'no', or null when the record has no structured details. */
  readonly overstay: 'yes' | 'no' | null;
  readonly dischargedOn: string | null;
  readonly description: string;
  readonly details: HospitalizationDetails | null;
}

export const HOSPITALIZATION_TYPE = 'hospitalization';
/** The code tables the grid, view and form read. */
export const HOSPITALIZATION_TABLES = ['hospitalization-type', 'hospitalization-reason', 'overstay-reason'];

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** The structured details of a health record, if it has any. */
export function hospitalizationOf(item: SectionItem): HospitalizationDetails | null {
  const details = (item as unknown as { details?: HealthDetails | null }).details;
  return details?.hospitalization ?? null;
}

export function hospitalizationRows(section: ProfileSection | undefined): HospitalizationRow[] {
  if (!section || section.restricted) return [];
  return section.items
    .filter((i) => i['type'] === HOSPITALIZATION_TYPE)
    .map((i): HospitalizationRow => {
      const h = hospitalizationOf(i);
      return {
        id: i.id,
        erVisitOn: h?.erVisitOn ?? null,
        admittedOn: h ? (h.admittedOn ?? null) : text(i['fromOn']),
        hospitalName: h?.hospitalName ?? text(i['provider']) ?? text(i['description']) ?? '',
        hospitalizationType: h?.hospitalizationType ?? null,
        overstay: h?.overstay ?? null,
        dischargedOn: h?.dischargedOn ?? text(i['toOn']),
        description: text(i['description']) ?? '',
        details: h,
      };
    })
    .sort((a, b) => startOf(b).localeCompare(startOf(a)));
}

/** The stay's first day (ER visit, else admission), for ordering: the latest first. */
export function startOf(r: HospitalizationRow): string {
  return r.erVisitOn ?? r.admittedOn ?? '';
}

/** The menu mark: how many hospitalizations, when the viewer may see health records. */
export function hospitalizationCount(p: PersonProfile): number | null {
  const health = p.sections['health'];
  if (!health || health.restricted) return null;
  return hospitalizationRows(health).length;
}
