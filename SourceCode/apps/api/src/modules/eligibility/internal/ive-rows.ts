import type { iveDetermination } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { IveAssistanceDisplay } from './ive-assistance-display.js';

type Row = typeof iveDetermination.$inferSelect;

/** Increment 188 (IVE-FC-4): the IV-E Supervisor dashboard's search fields (FD 11 img14). */
export interface IveListQuery {
  readonly clientId?: string | undefined;
  readonly first?: string | undefined;
  readonly last?: string | undefined;
  /** `YYYY-MM-DD`. */
  readonly removedOn?: string | undefined;
  /** An `ive-outcome` key, or `pending` (not yet determined). */
  readonly status?: string | undefined;
  readonly county?: string | undefined;
}

export type IveListRow = Awaited<ReturnType<IveRows['rows']>>[number];

/** Years and whole months between two `YYYY-MM-DD` dates (CJAMS "Removal Age", e.g. 7 yrs 3 mos). */
export function ageAt(birthDate: string, on: string): { years: number; months: number } {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  let months = (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0);
  if (months < 0) months = 0;
  return { years: Math.floor(months / 12), months: months % 12 };
}

/** The dashboard search (IVE-FC-4): every field given must match; text matches ignore case. */
export function matches(r: IveListRow, q: IveListQuery): boolean {
  const has = (v: string | null | undefined, term: string | undefined) =>
    !term?.trim() || (v ?? '').toLowerCase().includes(term.trim().toLowerCase());
  return (
    has(r.child?.personNumber, q.clientId) &&
    has(r.child?.givenName, q.first) &&
    has(r.child?.familyName, q.last) &&
    (!q.removedOn || r.removedOn === q.removedOn) &&
    (!q.status || (q.status === 'pending' ? !r.outcome : r.outcome === q.status)) &&
    has(`${r.jurisdiction ?? ''} ${r.child?.county ?? ''}`, q.county)
  );
}

/**
 * The IV-E Supervisor dashboard's Foster Care rows (increment 188, IVE-FC-5; FD 11 img14): Child
 * Name, Client ID, Case Number, Child Agency, Child Jurisdiction, Removal Date, Date of Birth, Removal
 * Age, Assigned To, Assignment Status, Eligible Status (Pending until determined) and Review Period.
 */
@Injectable()
export class IveRows {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly display: IveAssistanceDisplay,
  ) {}

  async rows(tx: Tx, rows: readonly Row[], agency = '') {
    const people = await this.persons.summaries(tx, [...new Set(rows.map((r) => r.childPersonId))]);
    const names = await this.users.names(
      tx,
      rows.flatMap((r) => [r.specialistId ?? '', r.supervisorId ?? '']),
    );
    const cases = await this.cases.readFacts(tx, [...new Set(rows.map((r) => r.caseId))]);
    const places = await this.display.jurisdictions(
      tx,
      [...cases.values()].map((c) => c.orgUnitId),
    );
    const tz = await this.calendar.timeZone(tx);
    const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
    const removed = new Map<string, string>();
    for (const id of new Set(rows.map((r) => r.removalEpisodeId)))
      removed.set(id, day((await this.cases.removalFacts(tx, id)).removedAt));
    return rows.map((r) => {
      const child = people.find((x) => x.id === r.childPersonId);
      const orgUnitId = cases.get(r.caseId)?.orgUnitId;
      const removedOn = removed.get(r.removalEpisodeId) ?? null;
      return {
        id: r.id,
        caseId: r.caseId,
        caseNumber: cases.get(r.caseId)?.caseNumber ?? '',
        type: r.type,
        periodNo: r.periodNo,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        status: r.status,
        outcome: r.outcome,
        child: child
          ? {
              id: child.id,
              name: `${child.givenName} ${child.familyName}`,
              birthDate: child.birthDate,
              personNumber: child.personNumber,
              givenName: child.givenName,
              familyName: child.familyName,
              county: child.county,
            }
          : null,
        agency,
        jurisdiction: orgUnitId ? (places.get(orgUnitId) ?? null) : null,
        removedOn,
        removalAge: child?.birthDate && removedOn ? ageAt(child.birthDate, removedOn) : null,
        reviewPeriod: { start: r.periodStart ?? removedOn, end: r.periodEnd },
        assignmentStatus: r.specialistId ? 'Assigned' : 'Unassigned',
        specialist: r.specialistId ? { id: r.specialistId, name: names[r.specialistId] ?? '' } : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }
}
