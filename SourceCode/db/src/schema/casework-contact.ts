import { boolean, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, owned } from './casework.js';
import { contactNoteColumns } from './columns.js';
import { tenantIsolation } from './tenancy.js';

/**
 * Contacts on a service case (data model §2 `contact`; reference `progressnote`; increment 18):
 * who was seen, where and why, with the narrative. Editable by the author for a configured window,
 * then corrected by addenda. Face-to-face contacts with a child in care count toward the monthly
 * caseworker visit.
 */
export const caseContact = caseworkSchema
  .table(
    'case_contact',
    {
      ...owned(),
      type: text('type').notNull(),
      purpose: text('purpose').notNull(),
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
      location: text('location'),
      participantPersonIds: uuid('participant_person_ids').array().notNull(),
      childSeenAlone: boolean('child_seen_alone').notNull().default(false),
      /** The visit took place where the child lives (federal monthly-visit measure). */
      inResidence: boolean('in_residence').notNull().default(false),
      narrative: text('narrative').notNull(),
      /** Increment 122 (CJAMS contact notes, as on CPS cases): purposes (contact-purpose), location
       * (contact-location), end time, initiated or received, attempted or completed, and who it is about. */
      purposes: text('purposes').array().notNull().default([]),
      locationCode: text('location_code'),
      endedAt: timestamp('ended_at', { withTimezone: true }),
      direction: text('direction'),
      completed: boolean('completed').notNull().default(true),
      subjectPersonIds: uuid('subject_person_ids').array().notNull().default([]),
      ...contactNoteColumns('service-case'),
      editableUntil: timestamp('editable_until', { withTimezone: true }).notNull(),
      addendumOf: uuid('addendum_of'),
    },
    () => [tenantIsolation('case_contact')],
  )
  .enableRLS();
