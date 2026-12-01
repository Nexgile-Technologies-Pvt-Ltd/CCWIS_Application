import { date, integer, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';
import { intakeSchema, report } from './intake.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

const onReport = () => ({
  ...standardColumns,
  ...softDelete,
  agencyId: agencyIdColumn().references(() => agency.id),
  reportId: uuid('report_id')
    .notNull()
    .references(() => report.id),
});

/**
 * Increment 98 (CJAMS "Quick Person Details" on the intake narrative): a person the screener notes
 * while taking the call, before searching for them — later searched and added to the report, which
 * links the card to the person record.
 */
export const quickPerson = intakeSchema
  .table(
    'quick_person',
    {
      ...onReport(),
      givenName: text('given_name').notNull(),
      familyName: text('family_name').notNull(),
      birthDate: date('birth_date'),
      /** Approximate age in years when the date of birth is not known. */
      age: integer('age'),
      sex: text('sex'),
      /** report-participant-role codes. */
      roles: text('roles').array().notNull(),
      /** The person record the card was resolved to, once searched and added. */
      resolvedPersonId: uuid('resolved_person_id').references(() => person.id),
    },
    () => [tenantIsolation('quick_person')],
  )
  .enableRLS();

/**
 * Increment 98 (CJAMS intake "Contact" tab): a contact made while screening — a call back to the
 * reporter, a collateral, law enforcement — with who took part and what was learned.
 */
export const intakeContact = intakeSchema
  .table(
    'intake_contact',
    {
      ...onReport(),
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
      /** intake-contact-type code. */
      type: text('type').notNull(),
      /** intake-contact-method code: phone, in person, email, … */
      method: text('method').notNull(),
      contactName: text('contact_name').notNull(),
      /** Participants of the report who took part. */
      participantIds: uuid('participant_ids').array().notNull().default([]),
      summary: text('summary').notNull(),
    },
    () => [tenantIsolation('intake_contact')],
  )
  .enableRLS();

/**
 * Increment 126 (CJAMS intake comments): a comment the intake worker or supervisor adds to the
 * intake, kept with who wrote it and when. Comments are not edited; a later one corrects an earlier.
 */
export const intakeComment = intakeSchema
  .table(
    'intake_comment',
    {
      ...onReport(),
      body: text('body').notNull(),
    },
    () => [tenantIsolation('intake_comment')],
  )
  .enableRLS();
