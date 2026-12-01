import { caseMember, removalEpisode, serviceLog } from '@ccwis/db';
import { and, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonDirectory, PersonSummary } from '../../person/person.api.js';

/** A child in out-of-home care: an approved removal, or one whose exit waits for approval. */
const IN_PLACEMENT = ['in-care', 'exit-requested'];

/** CJAMS ASSIGN CASE "PLACEMENT STATUS" (increment 181): whether a child of the case is in care. */
export type PlacementStatus = 'in-placement' | 'not-in-placement';
/** CJAMS ASSIGN CASE "SERVICE LOG STATUS" (increment 181): none kept, some still open, all complete. */
export type ServiceLogStatus = 'none' | 'open' | 'complete';

export interface CaseListBatch {
  /** Per case, the ids of its children (members with the child role), sealed members left out. */
  readonly children: ReadonlyMap<string, readonly string[]>;
  /** The children's summaries, by person id. */
  readonly people: ReadonlyMap<string, PersonSummary>;
  readonly placement: ReadonlyMap<string, PlacementStatus>;
  readonly serviceLogs: ReadonlyMap<string, ServiceLogStatus>;
}

/**
 * Increment 181 (video re-check 1.184, "Loading assign case…" for more than 5 s): what a service
 * case list shows about each case's people, placements and service logs, read in four queries for
 * the whole list. Before, every row ran its own member, person, county and badge queries (about ten
 * per case, for up to 200 cases, twice for the supervisor's two lists).
 */
export async function caseListBatch(
  tx: Tx,
  persons: PersonDirectory,
  caseIds: readonly string[],
): Promise<CaseListBatch> {
  const ids = [...new Set(caseIds)];
  if (!ids.length)
    return { children: new Map(), people: new Map(), placement: new Map(), serviceLogs: new Map() };
  const memberRows = await tx.db
    .select({ caseId: caseMember.caseId, personId: caseMember.personId, roles: caseMember.roles })
    .from(caseMember)
    .where(and(inArray(caseMember.caseId, ids), isNull(caseMember.deletedAt), isNull(caseMember.sealedAt)));
  const children = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const m of memberRows) if (m.roles.includes('child')) children.get(m.caseId)?.push(m.personId);
  const summaries = await persons.summaries(tx, [...new Set([...children.values()].flat())]);
  const inCare = await tx.db
    .select({ caseId: removalEpisode.caseId })
    .from(removalEpisode)
    .where(and(inArray(removalEpisode.caseId, ids), inArray(removalEpisode.status, IN_PLACEMENT)));
  const placed = new Set(inCare.map((r) => r.caseId));
  const logs = await tx.db
    .select({ caseId: serviceLog.caseId, start: serviceLog.actualStart, end: serviceLog.actualEnd })
    .from(serviceLog)
    .where(and(inArray(serviceLog.caseId, ids), isNull(serviceLog.deletedAt)));
  const serviceLogs = new Map<string, ServiceLogStatus>(ids.map((id) => [id, 'none']));
  for (const l of logs) {
    const open = !l.start || !l.end;
    if (open) serviceLogs.set(l.caseId, 'open');
    else if (serviceLogs.get(l.caseId) === 'none') serviceLogs.set(l.caseId, 'complete');
  }
  return {
    children,
    people: new Map(summaries.map((p) => [p.id, p])),
    placement: new Map(ids.map((id) => [id, placed.has(id) ? 'in-placement' : 'not-in-placement'])),
    serviceLogs,
  };
}

/** The county most of the children live in (increment 75 source `children`), as `CaseCounty.of`. */
export function childrenCounty(children: readonly (PersonSummary | undefined)[]): string | null {
  const counts = new Map<string, number>();
  for (const p of children) if (p?.county) counts.set(p.county, (counts.get(p.county) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}
