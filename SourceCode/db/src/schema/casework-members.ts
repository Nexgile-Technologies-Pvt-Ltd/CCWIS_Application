import { date, integer, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, owned } from './casework.js';
import { softDelete } from './columns.js';
import { person } from './person.js';
import { tenantIsolation } from './tenancy.js';

/** The people on a service case (module casework; moved from casework.ts in increment 143). */
export const caseMember = caseworkSchema
  .table(
    'case_member',
    {
      ...owned(),
      ...softDelete,
      personId: uuid('person_id')
        .notNull()
        .references(() => person.id),
      /** Code values (case-member-role), e.g. child, parent, caregiver. */
      roles: text('roles').array().notNull(),
      /** The member's birth identity was sealed when the adoption broke the link (increment 29). */
      sealedAt: timestamp('sealed_at', { withTimezone: true }),
      /** Increment 93 (CJAMS "Confirmed"): the worker verified who this person is. */
      confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
      confirmedBy: uuid('confirmed_by'),
      /** Increment 143 (CJAMS Person Role): person-role code from the intake (null when not recorded). */
      personRole: text('person_role'),
    },
    () => [tenantIsolation('case_member')],
  )
  .enableRLS();

/**
 * Increment 190 (ROH-27; CJAMS Risk of Harm document, Note under image7): an intake quick person
 * card carried to the service case. The worker completes it (finds or adds the person, who joins
 * the case) or asks to remove it; the supervisor approves the removal. Status follows the
 * `casework.quick-person` workflow (open, removal-requested, completed, removed).
 */
export const caseQuickPerson = caseworkSchema
  .table(
    'case_quick_person',
    {
      ...owned(),
      ...softDelete,
      /** The intake quick person card it came from (intake module; no cross-schema reference). */
      intakeCardId: uuid('intake_card_id'),
      givenName: text('given_name').notNull(),
      familyName: text('family_name').notNull(),
      birthDate: date('birth_date'),
      age: integer('age'),
      sex: text('sex'),
      /** participant-role codes from the card. */
      roles: text('roles').array().notNull(),
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** The person the card was completed as (who then joins the case). */
      personId: uuid('person_id').references(() => person.id),
      removalReason: text('removal_reason'),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
    },
    () => [tenantIsolation('case_quick_person')],
  )
  .enableRLS();
