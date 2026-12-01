import { educationRecord, healthRecord, person, relationship, workerSafety } from '@ccwis/db';
import { ValidationError } from '@ccwis/contracts';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { HealthDetails, HealthEvent, PersonWellbeing } from '../person.api.js';
import { HealthDetailsBody } from './health-details.js';

/** Person health, education and prior-permanency facts (split from person.service.ts, increment 93). */
export async function wellbeing(tx: Tx, ids: readonly string[]): Promise<PersonWellbeing[]> {
  if (ids.length === 0) return [];
  const list = [...ids];
  const people = await tx.db.select().from(person).where(inArray(person.id, list));
  const health = await tx.db
    .select({
      // Increment 242: the record id, so a removal's disability band can end a condition it answers No.
      id: healthRecord.id,
      personId: healthRecord.personId,
      type: healthRecord.type,
      afcarsCondition: healthRecord.afcarsCondition,
      fromOn: healthRecord.fromOn,
      toOn: healthRecord.toOn,
      // Video 10 validation (216): an exam's nature, for the out-of-home exam items (233).
      examNature: sql<string | null>`${healthRecord.details} -> 'examination' ->> 'natureOfExam'`,
    })
    .from(healthRecord)
    .where(and(inArray(healthRecord.personId, list), isNull(healthRecord.deletedAt)));
  const education = await tx.db
    .select({
      personId: educationRecord.personId,
      enrollment: educationRecord.enrollment,
      level: educationRecord.level,
      iep: educationRecord.iep,
      specialEducation: educationRecord.specialEducation,
      fromOn: educationRecord.fromOn,
      toOn: educationRecord.toOn,
    })
    .from(educationRecord)
    .where(and(inArray(educationRecord.personId, list), isNull(educationRecord.deletedAt)));
  const parenthood = await tx.db
    .select({ parent: relationship.personAId, child: relationship.personBId })
    .from(relationship)
    .where(
      and(
        inArray(relationship.personAId, list),
        eq(relationship.type, 'parent'),
        isNull(relationship.deletedAt),
      ),
    );
  return people.map((p) => ({
    id: p.id,
    health: health.filter((h) => h.personId === p.id).map(({ personId: _, ...h }) => h),
    education: education.filter((e) => e.personId === p.id).map(({ personId: _, ...e }) => e),
    childIds: parenthood.filter((r) => r.parent === p.id).map((r) => r.child),
    priorAdoption: p.priorAdoption,
    priorAdoptionOn: p.priorAdoptionOn,
    priorAdoptionIntercountry: p.priorAdoptionIntercountry,
    priorGuardianship: p.priorGuardianship,
    priorGuardianshipOn: p.priorGuardianshipOn,
  }));
}

export async function addHealthEvent(tx: Tx, personId: string, event: HealthEvent): Promise<string> {
  const [row] = await tx.db
    .insert(healthRecord)
    .values({
      agencyId: tx.actor.agencyId,
      personId,
      type: event.type,
      description: event.description,
      provider: event.provider ?? null,
      fromOn: event.fromOn,
      afcarsCondition: event.afcarsCondition ?? null,
      toOn: event.toOn ?? null,
      details: eventDetails(event.details),
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    })
    .returning({ id: healthRecord.id });
  if (!row) throw new Error('Insert returned nothing');
  // Health details are sensitive: the audit names the record, not its content.
  await tx.audit({
    action: 'person.health-added',
    entityType: 'person',
    entityId: personId,
    after: { itemId: row.id, type: event.type },
  });
  return row.id;
}

export async function endHealthEvent(
  tx: Tx,
  personId: string,
  recordId: string,
  toOn: string,
): Promise<void> {
  await tx.db
    .update(healthRecord)
    .set({
      toOn,
      // Increment 230: a hospitalization's discharge date is the end of the stay.
      details: sql`CASE WHEN ${healthRecord.details} ? 'hospitalization'
        THEN jsonb_set(${healthRecord.details}, '{hospitalization,dischargedOn}', to_jsonb(${toOn}::text))
        ELSE ${healthRecord.details} END`,
      updatedBy: tx.actor.userId,
      updatedAt: tx.now,
    })
    .where(and(eq(healthRecord.id, recordId), eq(healthRecord.personId, personId)));
  await tx.audit({
    action: 'person.health-updated',
    entityType: 'person',
    entityId: personId,
    after: { itemId: recordId, toOn },
  });
}

/**
 * Increment 103 (CJAMS case summary "Danger to DHS worker"): the people with a current worker-safety
 * answer of yes to the danger-to-worker question.
 */
export async function dangerToWorker(tx: Tx, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await tx.db
    .select({ personId: workerSafety.personId })
    .from(workerSafety)
    .where(
      and(
        inArray(workerSafety.personId, [...ids]),
        eq(workerSafety.question, 'danger-to-worker'),
        eq(workerSafety.answer, 'yes'),
        isNull(workerSafety.deletedAt),
        isNull(workerSafety.toOn),
      ),
    );
  return [...new Set(rows.map((r) => r.personId))];
}

/** Increment 230: details another module passes are checked against the same shape as the profile's. */
function eventDetails(details: HealthDetails | undefined): HealthDetails {
  if (!details) return {};
  const parsed = HealthDetailsBody.safeParse(details);
  if (!parsed.success)
    throw new ValidationError(
      'The health record details are not valid.',
      parsed.error.issues.map((i) => ({
        field: ['details', ...i.path].join('.'),
        code: 'INVALID',
        message: i.message,
      })),
    );
  return parsed.data;
}
