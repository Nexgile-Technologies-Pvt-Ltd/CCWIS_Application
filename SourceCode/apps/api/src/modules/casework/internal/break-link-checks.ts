import { removalEpisode } from '@ccwis/db';
import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { AdoptionRow } from './adoption-checks.js';
import { members } from './casework.store.js';
import type { CourtLink } from './court-link.js';
import type { RemovalListeners } from './removal-listeners.js';
import { activeRemovals, placements } from './removal.store.js';

const ENDED_RIGHTS = new Set(['terminated', 'relinquished', 'deceased-parent']);
const PRE_ADOPTIVE = 'pre-adoptive-home';

/**
 * Increment 283 (D19): a date without a time, in the agency's time zone (a UTC date is a day ahead in
 * the evening). `timeZone` undefined keeps the UTC day (callers without a calendar).
 */
export function dayIn(timeZone: string | undefined, d: Date | null): string | null {
  if (!d) return null;
  if (!timeZone) return d.toISOString().slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
}

/**
 * Increment 189 (ADP-29; FD 07 ¶160-166, img1, MAP r443-449, S-ADP r103-104) and increment 283
 * (ADP4-23, ADP4-26): what the Break the link form fills in and checks beyond the product's guards:
 * - "Child is legally free" with the TPR date of parent 1 and parent 2 (the court's records);
 * - "Child was in an approved pre-adoptive placement and removal" with the provider, the placement
 *   begin and end, and the removal start and end;
 * - "Adoptive placement agreement has been signed" with the date: parent 1's signature on the adoption
 *   subsidy agreement (increment 272), else the date the worker recorded;
 * - "Adoption has been finalised" with the finalisation date: the adoption DECREE's order date (D9: not
 *   the hearing date), enabled once the removal has ended.
 * The worker and the supervisor read the same facts (D10).
 */
export async function breakLinkFacts(
  tx: Tx,
  deps: { court: CourtLink; listeners: RemovalListeners; timeZone?: string | undefined },
  row: AdoptionRow,
) {
  const day = (d: Date | null) => dayIn(deps.timeZone, d);
  const parents = (await members(tx, row.caseId, true))
    .filter((m) => m.roles.includes('parent'))
    .map((m) => m.personId);
  const rights = (await deps.court.parentalRightsForChild(tx, row.childPersonId))
    .filter((r) => ENDED_RIGHTS.has(r.status) && !r.appealed)
    .sort((a, b) => (a.effectiveOn ?? '').localeCompare(b.effectiveOn ?? ''));
  const tprDates = rights
    .slice(0, 2)
    .map((r) => r.effectiveOn)
    .filter((d): d is string => Boolean(d));
  const legallyFree = parents.length > 0 && parents.every((p) => rights.some((r) => r.parentPersonId === p));

  const episodes = await tx.db
    .select()
    .from(removalEpisode)
    .where(and(eq(removalEpisode.caseId, row.caseId), eq(removalEpisode.childPersonId, row.childPersonId)))
    .orderBy(asc(removalEpisode.removedAt));
  const placed = (
    await placements(
      tx,
      episodes.map((e) => e.id),
    )
  )
    .filter((p) => p.setting === PRE_ADOPTIVE && ['approved', 'ended'].includes(p.status))
    .pop();
  const episode = placed ? episodes.find((e) => e.id === placed.episodeId) : undefined;
  const placement = placed
    ? {
        providerId: placed.providerRefId,
        setting: placed.setting,
        status: placed.status,
        beginOn: day(placed.startAt),
        endOn: day(placed.endAt),
        removalStartOn: day(episode?.removedAt ?? null),
        removalEndOn: day(episode?.exitAt ?? null),
      }
    : null;
  const removalEnded = !(await activeRemovals(tx, row.caseId)).some(
    (r) => r.childPersonId === row.childPersonId,
  );

  const fromAgreement =
    (await deps.listeners.placementDates(tx, row.childPersonId)).agreementSignedOn ?? null;
  const agreementSignedOn = fromAgreement ?? row.breakAgreementSignedOn;
  const decree = (await deps.court.ordersForChild(tx, row.caseId, row.childPersonId))
    .filter((o) => o.type === 'adoption-decree' && o.orderedOn)
    .map((o) => o.orderedOn as string)
    .sort()
    .at(-1);
  const finalizationOn = decree ?? row.finalisedOn;
  return {
    details: {
      tprParent1On: tprDates[0] ?? null,
      tprParent2On: tprDates[1] ?? null,
      placement,
      agreementSignedOn,
      agreementFromSubsidy: Boolean(fromAgreement),
      removalEnded,
      finalizationOn,
    },
    checks: [
      {
        key: 'legally-free',
        label: 'Child is legally free (parental rights of each parent ended)',
        met: legallyFree,
        detail: tprDates.length ? `TPR ${tprDates.join(' and ')}` : 'No termination recorded',
      },
      {
        key: 'pre-adoptive-placement',
        label: 'Child was in an approved pre-adoptive placement and removal',
        met: Boolean(placement),
        detail: placement
          ? `${placement.beginOn} to ${placement.endOn ?? 'now'}`
          : 'Record and approve the pre-adoptive placement',
      },
      {
        key: 'agreement-signed',
        label: 'Adoptive placement agreement has been signed',
        met: Boolean(agreementSignedOn),
        detail: agreementSignedOn ?? 'Record the date the agreement was signed',
      },
    ],
  };
}
