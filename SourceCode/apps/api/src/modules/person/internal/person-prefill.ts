import { calendarDateIn } from '@ccwis/contracts';
import { contactMethod, educationRecord, healthRecord, personAddress, programAssignment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import type { PersonPrefill, PersonPrefillReader, ProgramAssignmentFact } from '../person.api.js';

const PHONES = ['mobile', 'home-phone', 'work-phone'];
/** Health record types summarised for an assessment (medications are listed on their own). */
const SUMMARY_TYPES = ['condition', 'allergy'];

/** Current first (no end date), then the latest start, then the latest entry. */
type Section = {
  personId: AnyPgColumn;
  deletedAt: AnyPgColumn;
  toOn: AnyPgColumn;
  fromOn: AnyPgColumn;
  createdAt: AnyPgColumn;
};
const currentFirst = (t: Section) => [sql`${t.toOn} IS NOT NULL`, desc(t.fromOn), desc(t.createdAt)];

/**
 * Increment 204 (A-15, A-16): what an assessment form pre-fills from the person record — the
 * current address and phone, the current school and grade and, only for a caller allowed to see
 * health, a health summary and the medications (each such read is audited). A confidential address
 * is withheld from a caller without the sensitive read: never widened beyond the person profile.
 */
@Injectable()
export class PersonPrefillService implements PersonPrefillReader {
  constructor(@Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar) {}

  async prefill(
    tx: Tx,
    ids: readonly string[],
    access: { readonly health: boolean; readonly confidentialAddress: boolean },
  ): Promise<PersonPrefill[]> {
    const list = [...new Set(ids)].filter(Boolean);
    if (list.length === 0) return [];
    const live = (t: Section) => and(inArray(t.personId, list), isNull(t.deletedAt));
    const addresses = await tx.db
      .select()
      .from(personAddress)
      .where(and(live(personAddress), isNull(personAddress.toOn)))
      .orderBy(desc(personAddress.isCurrent), ...currentFirst(personAddress));
    const phones = await tx.db
      .select()
      .from(contactMethod)
      .where(and(live(contactMethod), inArray(contactMethod.type, PHONES), isNull(contactMethod.toOn)))
      .orderBy(desc(contactMethod.preferred), ...currentFirst(contactMethod));
    const schools = await tx.db
      .select()
      .from(educationRecord)
      .where(and(live(educationRecord), isNull(educationRecord.toOn)))
      .orderBy(...currentFirst(educationRecord));
    const health = access.health
      ? await tx.db
          .select()
          .from(healthRecord)
          .where(and(live(healthRecord), isNull(healthRecord.toOn)))
          .orderBy(...currentFirst(healthRecord))
      : [];
    if (access.health)
      for (const personId of list)
        await tx.audit({
          action: 'person.sensitive-viewed',
          entityType: 'person',
          entityId: personId,
          after: { sections: ['health'], purpose: 'assessment-prefill' },
        });
    return list.map((personId) => {
      const a = addresses.find((r) => r.personId === personId);
      const hidden = Boolean(a?.confidential) && !access.confidentialAddress;
      const p = phones.find((r) => r.personId === personId);
      const s = schools.find((r) => r.personId === personId);
      const h = health.filter((r) => r.personId === personId);
      return {
        personId,
        address:
          a && !hidden
            ? {
                line1: a.line1,
                line2: a.line2,
                city: a.city,
                state: a.state,
                postalCode: a.postalCode,
                county: a.county,
              }
            : null,
        addressConfidential: hidden,
        phone: p ? { type: p.type, value: p.value } : null,
        school: s ? { name: s.school, grade: s.currentGrade ?? s.grade } : null,
        health: access.health
          ? {
              summary: h
                .filter((r) => SUMMARY_TYPES.includes(r.type))
                .map((r) => ({ type: r.type, description: r.description })),
              medications: h
                .filter((r) => r.type === 'medication')
                .map((r) => ({
                  description: r.description,
                  psychotropic: r.psychotropic,
                  provider: r.provider,
                })),
            }
          : null,
      };
    });
  }

  async openAssignments(tx: Tx, recordType: string, recordId: string): Promise<ProgramAssignmentFact[]> {
    const today = calendarDateIn(tx.now, await this.calendar.timeZone(tx));
    return tx.db
      .select({
        id: programAssignment.id,
        personId: programAssignment.personId,
        programArea: programAssignment.programArea,
        subProgramArea: programAssignment.subProgramArea,
        startOn: programAssignment.startOn,
      })
      .from(programAssignment)
      .where(
        and(
          eq(programAssignment.recordType, recordType),
          eq(programAssignment.recordId, recordId),
          or(isNull(programAssignment.endOn), gt(programAssignment.endOn, today)),
          isNull(programAssignment.deletedAt),
        ),
      )
      .orderBy(desc(programAssignment.startOn));
  }
}
