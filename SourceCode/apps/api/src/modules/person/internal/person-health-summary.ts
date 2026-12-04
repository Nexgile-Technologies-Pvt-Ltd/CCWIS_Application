import { healthRecord } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonHealthReader, PersonHealthRecord } from '../person.api.js';

/**
 * Increment 240 (B14 SELF-CARE & HEALTH): a person's current health records of some types (no end
 * date, not deleted), oldest first, for another module's automatic fields: diagnoses, allergies,
 * medications, health insurance and health care providers. Health is sensitive: the caller checks
 * `person.sensitive.read` first (as the profile does), and every read is audited with its purpose.
 */
@Injectable()
export class PersonHealthSummaryService implements PersonHealthReader {
  async current(
    tx: Tx,
    personId: string,
    types: readonly string[],
    purpose: string,
  ): Promise<PersonHealthRecord[]> {
    if (types.length === 0) return [];
    const rows = await tx.db
      .select({
        type: healthRecord.type,
        description: healthRecord.description,
        provider: healthRecord.provider,
        fromOn: healthRecord.fromOn,
      })
      .from(healthRecord)
      .where(
        and(
          eq(healthRecord.personId, personId),
          inArray(healthRecord.type, [...types]),
          isNull(healthRecord.toOn),
          isNull(healthRecord.deletedAt),
        ),
      )
      .orderBy(asc(healthRecord.fromOn), asc(healthRecord.createdAt));
    await tx.audit({
      action: 'person.sensitive-viewed',
      entityType: 'person',
      entityId: personId,
      after: { sections: ['health'], purpose },
    });
    return rows;
  }

  async currentOf(
    tx: Tx,
    personIds: readonly string[],
    types: readonly string[],
  ): Promise<Map<string, PersonHealthRecord[]>> {
    const out = new Map<string, PersonHealthRecord[]>();
    if (!personIds.length || !types.length) return out;
    const rows = await tx.db
      .select({
        personId: healthRecord.personId,
        type: healthRecord.type,
        description: healthRecord.description,
        provider: healthRecord.provider,
        fromOn: healthRecord.fromOn,
      })
      .from(healthRecord)
      .where(
        and(
          inArray(healthRecord.personId, [...personIds]),
          inArray(healthRecord.type, [...types]),
          isNull(healthRecord.toOn),
          isNull(healthRecord.deletedAt),
        ),
      )
      .orderBy(asc(healthRecord.fromOn), asc(healthRecord.createdAt));
    for (const { personId, ...record } of rows) out.set(personId, [...(out.get(personId) ?? []), record]);
    return out;
  }
}
