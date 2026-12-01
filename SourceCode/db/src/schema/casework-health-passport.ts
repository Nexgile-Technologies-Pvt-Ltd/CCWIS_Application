import { sql } from 'drizzle-orm';
import { check, date, index, text, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, owned } from './casework.js';
import { person } from './person.js';
import { tenantIsolation } from './tenancy.js';

/**
 * Increment 229 (spec part B, B7 "Health Passport"): whether the child's health passport was given
 * to the caregiver of one placement or living arrangement, and on which date. One row per answer;
 * the latest answer for a placement or living arrangement is the current one.
 */
export const healthPassport = caseworkSchema
  .table(
    'health_passport',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** casework.placement or casework.living-arrangement. */
      subjectType: text('subject_type').notNull(),
      subjectId: uuid('subject_id').notNull(),
      /** yes | no: "Health Passport Provided to Child's Caregiver?" */
      provided: text('provided').notNull(),
      providedOn: date('provided_on').notNull(),
    },
    (t) => [
      index('health_passport_case_idx').on(t.caseId, t.childPersonId),
      check(
        'health_passport_subject_type_check',
        sql`${t.subjectType} in ('casework.placement', 'casework.living-arrangement')`,
      ),
      check('health_passport_provided_check', sql`${t.provided} in ('yes', 'no')`),
      tenantIsolation('health_passport'),
    ],
  )
  .enableRLS();
