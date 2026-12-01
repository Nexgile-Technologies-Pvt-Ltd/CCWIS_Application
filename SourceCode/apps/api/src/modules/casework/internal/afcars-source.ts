import {
  adoption,
  caseContact,
  guardianship,
  livingArrangement,
  permanencyPlan,
  permanencyReview,
  placement,
  removalEpisode,
} from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, arrayContained, arrayOverlaps, asc, eq, gte, inArray, isNull, lt, not, or } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { AfcarsEpisode, AfcarsPermanencyPlan, CaseworkAfcarsSource } from '../casework.api.js';

/** Episodes in which the agency had placement and care responsibility (approved removals). */
const IN_CARE = ['in-care', 'exit-requested', 'ended'];

/** The casework side of the AFCARS out-of-home care file (increment 31). */
@Injectable()
export class AfcarsSource implements CaseworkAfcarsSource {
  async removalsWithReasonsOutside(tx: Tx, current: readonly string[]) {
    const rows = await tx.db
      .select({
        removalId: removalEpisode.id,
        caseId: removalEpisode.caseId,
        childPersonId: removalEpisode.childPersonId,
        removedAt: removalEpisode.removedAt,
        status: removalEpisode.status,
        reasons: removalEpisode.reasons,
      })
      .from(removalEpisode)
      .where(
        and(
          inArray(removalEpisode.status, IN_CARE),
          not(arrayContained(removalEpisode.reasons, [...current])),
        ),
      )
      .orderBy(asc(removalEpisode.removedAt))
      .limit(500);
    return rows;
  }

  async episodesOverlapping(tx: Tx, from: Date, to: Date): Promise<AfcarsEpisode[]> {
    const episodes = await tx.db
      .select()
      .from(removalEpisode)
      .where(
        and(
          inArray(removalEpisode.status, IN_CARE),
          lt(removalEpisode.removedAt, to),
          or(
            inArray(removalEpisode.status, ['in-care', 'exit-requested']),
            isNull(removalEpisode.exitAt),
            gte(removalEpisode.exitAt, from),
          ),
        ),
      )
      .orderBy(asc(removalEpisode.removedAt));
    if (episodes.length === 0) return [];
    const ids = episodes.map((e) => e.id);
    const placed = await tx.db
      .select({
        episodeId: placement.episodeId,
        setting: placement.setting,
        providerId: placement.providerRefId,
        location: placement.location,
        jurisdiction: placement.jurisdiction,
        startAt: placement.startAt,
        endAt: placement.endAt,
      })
      .from(placement)
      .where(and(inArray(placement.episodeId, ids), inArray(placement.status, ['approved', 'ended'])))
      .orderBy(asc(placement.startAt));
    const away = await tx.db
      .select({
        episodeId: livingArrangement.episodeId,
        type: livingArrangement.type,
        startAt: livingArrangement.startAt,
        endAt: livingArrangement.endAt,
      })
      .from(livingArrangement)
      .where(and(inArray(livingArrangement.episodeId, ids), eq(livingArrangement.status, 'active')))
      .orderBy(asc(livingArrangement.startAt));
    return episodes.map((e) => {
      const ended = e.status === 'ended';
      return {
        removalId: e.id,
        caseId: e.caseId,
        childPersonId: e.childPersonId,
        removedAt: e.removedAt,
        recordedAt: e.createdAt,
        reasons: e.reasons,
        exitAt: ended ? e.exitAt : null,
        exitRecordedAt: ended ? e.exitRecordedAt : null,
        exitReason: ended ? e.exitReason : null,
        exitTransferAgency: ended ? e.exitTransferAgency : null,
        environmentAtRemoval: e.environmentAtRemoval,
        traffickingBefore: e.traffickingBefore,
        traffickingBeforeReportedOn: e.traffickingBeforeReportedOn,
        traffickingInCare: e.traffickingInCare,
        traffickingInCareReportDates: e.traffickingInCareReportDates,
        placements: placed.filter((p) => p.episodeId === e.id).map(({ episodeId: _, ...p }) => p),
        livingArrangements: away.filter((a) => a.episodeId === e.id).map(({ episodeId: _, ...a }) => a),
      };
    });
  }

  async permanencyPlans(tx: Tx, childPersonIds: readonly string[]): Promise<AfcarsPermanencyPlan[]> {
    if (childPersonIds.length === 0) return [];
    return tx.db
      .select({
        childPersonId: permanencyPlan.childPersonId,
        primaryGoal: permanencyPlan.primaryGoal,
        goalSetOn: permanencyPlan.goalSetOn,
      })
      .from(permanencyPlan)
      .where(
        and(
          inArray(permanencyPlan.childPersonId, [...childPersonIds]),
          inArray(permanencyPlan.status, ['approved', 'superseded', 'ended']),
        ),
      )
      .orderBy(asc(permanencyPlan.goalSetOn));
  }

  async adoptions(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    return tx.db
      .select({
        childPersonId: adoption.childPersonId,
        status: adoption.status,
        maritalStatus: adoption.adoptiveMaritalStatus,
        relationship: adoption.adoptiveRelationship,
        jurisdiction: adoption.adoptionJurisdiction,
        newPersonId: adoption.newPersonId,
        providerId: adoption.adoptiveProviderId,
      })
      .from(adoption)
      .where(inArray(adoption.childPersonId, [...childPersonIds]));
  }

  async guardianships(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    return tx.db
      .select({
        childPersonId: guardianship.childPersonId,
        status: guardianship.status,
        maritalStatus: guardianship.maritalStatus,
        relationship: guardianship.relationship,
        jurisdiction: guardianship.jurisdiction,
        providerId: guardianship.guardianProviderId,
      })
      .from(guardianship)
      .where(inArray(guardianship.childPersonId, [...childPersonIds]));
  }

  async reviewDates(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    return tx.db
      .select({ childPersonId: permanencyPlan.childPersonId, reviewedOn: permanencyReview.reviewedOn })
      .from(permanencyReview)
      .innerJoin(permanencyPlan, eq(permanencyPlan.id, permanencyReview.planId))
      .where(
        and(
          inArray(permanencyPlan.childPersonId, [...childPersonIds]),
          // Increment 235: a review waiting for the supervisor or rejected is not a review held yet.
          inArray(permanencyReview.status, ['recorded', 'approved']),
        ),
      )
      .orderBy(asc(permanencyReview.reviewedOn));
  }

  async contacts(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    const rows = await tx.db
      .select({
        participants: caseContact.participantPersonIds,
        type: caseContact.type,
        occurredAt: caseContact.occurredAt,
        inResidence: caseContact.inResidence,
      })
      .from(caseContact)
      // A correction (addendum) is not a second visit.
      .where(
        and(
          arrayOverlaps(caseContact.participantPersonIds, [...childPersonIds]),
          isNull(caseContact.addendumOf),
        ),
      )
      .orderBy(asc(caseContact.occurredAt));
    const wanted = new Set(childPersonIds);
    return rows.flatMap((r) =>
      r.participants
        .filter((p) => wanted.has(p))
        .map((childPersonId) => ({
          childPersonId,
          type: r.type,
          occurredAt: r.occurredAt,
          inResidence: r.inResidence,
        })),
    );
  }
}
