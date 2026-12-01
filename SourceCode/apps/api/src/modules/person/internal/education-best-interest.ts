import { educationRecord } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import type { BestInterestOutcome, PersonEducationWriter } from '../person.api.js';

/**
 * Increment 207: an approved Best Interest Determination for Educational Placement is recorded on
 * the child's Education record, as a row of its Best Interest Determination grid (the same row
 * shape and stamp the profile's Education Details save gives, profile-education.ts). The row goes
 * on the current record (no end date, then the latest start); a child with no Education record gets
 * one, named after the school the determination gives, starting on the meeting date.
 */
@Injectable()
export class EducationBestInterestService implements PersonEducationWriter {
  constructor(@Inject(USER_DIRECTORY) private readonly users: UserDirectory) {}

  async recordBestInterest(
    tx: Tx,
    outcome: BestInterestOutcome,
  ): Promise<{ recordId: string; created: boolean }> {
    const by = tx.actor.userId;
    const row = {
      id: randomUUID(),
      placementOn: outcome.decidedOn,
      placementInfo: outcome.note,
      determination: outcome.determination,
      meetingOn: outcome.meetingOn,
      updatedBy: by,
      updatedByName: (await this.users.names(tx, [by]))[by] ?? 'Unknown user',
      updatedOn: tx.now.toISOString(),
    };
    const t = educationRecord;
    const [current] = await tx.db
      .select({ id: t.id, version: t.version, bestInterest: t.bestInterest })
      .from(t)
      .where(and(eq(t.personId, outcome.personId), isNull(t.deletedAt)))
      .orderBy(sql`${t.toOn} IS NOT NULL`, desc(t.fromOn), desc(t.createdAt))
      .limit(1);
    let recordId: string;
    if (current) {
      recordId = current.id;
      await tx.db
        .update(t)
        .set({
          bestInterest: [...((current.bestInterest ?? []) as unknown[]), row],
          version: current.version + 1,
          updatedBy: by,
          updatedAt: tx.now,
        })
        .where(eq(t.id, current.id));
    } else {
      const [created] = await tx.db
        .insert(t)
        .values({
          agencyId: tx.actor.agencyId,
          personId: outcome.personId,
          school: outcome.school || 'School not recorded',
          fromOn: outcome.meetingOn ?? outcome.decidedOn,
          bestInterest: [row],
          createdBy: by,
          updatedBy: by,
        })
        .returning({ id: t.id });
      recordId = created!.id;
    }
    await tx.audit({
      action: current ? 'person.education-updated' : 'person.education-added',
      entityType: 'person',
      entityId: outcome.personId,
      after: {
        itemId: recordId,
        bestInterest: row.id,
        determination: outcome.determination,
        source: outcome.source,
      },
    });
    return { recordId, created: !current };
  }
}
