import { adoption, guardianship, livingArrangement, placement, removalEpisode } from '@ccwis/db';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { AssistanceFacts } from '../casework.api.js';

/**
 * Increment 171: what the IV-E adoption and guardianship assistance worksheets inherit from the
 * case (FD 12 "Bio case > Permanency Plan"; FD 13 "GAP Permanency plan", "Placement section"): the
 * child's latest adoption and guardianship records and the latest placement start.
 */
export async function assistanceFacts(
  tx: Tx,
  caseId: string,
  childPersonId: string,
): Promise<AssistanceFacts> {
  const [a] = await tx.db
    .select()
    .from(adoption)
    .where(and(eq(adoption.caseId, caseId), eq(adoption.childPersonId, childPersonId)))
    .orderBy(desc(adoption.createdAt))
    .limit(1);
  const [g] = await tx.db
    .select()
    .from(guardianship)
    .where(and(eq(guardianship.caseId, caseId), eq(guardianship.childPersonId, childPersonId)))
    .orderBy(desc(guardianship.createdAt))
    .limit(1);
  const [p] = await tx.db
    .select({ startAt: placement.startAt, providerId: placement.providerRefId })
    .from(placement)
    .innerJoin(removalEpisode, eq(removalEpisode.id, placement.episodeId))
    .where(and(eq(placement.caseId, caseId), eq(removalEpisode.childPersonId, childPersonId)))
    .orderBy(desc(placement.startAt))
    .limit(1);
  // Increment 275 (Q10): the last approved or ended placement and its setting (the rate cap).
  const [last] = await tx.db
    .select({ setting: placement.setting, startAt: placement.startAt, endAt: placement.endAt })
    .from(placement)
    .innerJoin(removalEpisode, eq(removalEpisode.id, placement.episodeId))
    .where(
      and(
        eq(placement.caseId, caseId),
        eq(removalEpisode.childPersonId, childPersonId),
        inArray(placement.status, ['approved', 'ended']),
      ),
    )
    .orderBy(desc(placement.startAt))
    .limit(1);
  return {
    adoption: a
      ? {
          id: a.id,
          status: a.status,
          finalisedOn: a.finalisedOn,
          breakCourtOrderOn: a.breakCourtOrderOn,
          adoptiveProviderId: a.adoptiveProviderId,
        }
      : null,
    guardianship: g
      ? {
          id: g.id,
          status: g.status,
          applicationOn: g.applicationOn,
          finalisedOn: g.finalisedOn,
          guardianProviderId: g.guardianProviderId,
          secondaryProviderId: g.secondaryProviderId,
        }
      : null,
    latestPlacement: p ? { startAt: p.startAt, providerId: p.providerId } : null,
    lastPlacement: last ? { setting: last.setting, startAt: last.startAt, endAt: last.endAt } : null,
  };
}

/**
 * Increment 183 (FD 11 img37 "Placements & Living Arrangements"): the episode's living arrangements
 * (active ones: not those waiting for or returned by the supervisor), oldest first, with the address as one line.
 */
export async function episodeLivingArrangements(tx: Tx, removalId: string) {
  const rows = await tx.db
    .select({
      type: livingArrangement.type,
      startAt: livingArrangement.startAt,
      endAt: livingArrangement.endAt,
      details: livingArrangement.details,
    })
    .from(livingArrangement)
    .where(and(eq(livingArrangement.episodeId, removalId), eq(livingArrangement.status, 'active')))
    .orderBy(asc(livingArrangement.startAt));
  return rows.map((r) => {
    const a = (r.details['address'] ?? null) as Record<string, string | undefined> | null;
    const address = a
      ? [a['line1'], a['line2'], a['city'], [a['state'], a['zip']].filter(Boolean).join('-')]
          .filter(Boolean)
          .join(', ')
      : null;
    return { type: r.type, startAt: r.startAt, endAt: r.endAt, address: address || null };
  });
}
