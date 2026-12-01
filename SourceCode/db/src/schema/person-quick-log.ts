import { index, text, uuid } from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';
import { person, personSchema } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Increment 213 (C-1.2 "Quick person history"): a log of persons handled through a quick person
 * card, on the record where it happened (an intake report, a CPS case or a service case). Who and
 * when are the DM2 `created_by` and `created_at`; the row is never changed after it is written.
 * The record and the card are other modules' ids (no cross-schema reference).
 */
export const quickPersonLog = personSchema
  .table(
    'quick_person_log',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** intake.report, investigation.case or casework.service-case. */
      recordType: text('record_type').notNull(),
      recordId: uuid('record_id').notNull(),
      /** The quick person card (intake or service case) the entry is about. */
      cardId: uuid('card_id'),
      givenName: text('given_name').notNull(),
      familyName: text('family_name').notNull(),
      /** The person record the card became, once there is one. */
      personId: uuid('person_id').references(() => person.id),
      /** added | resolved | completed | removal-requested | removed | removal-rejected | carried */
      activity: text('activity').notNull(),
    },
    (t) => [
      index('quick_person_log_record_idx').on(t.recordType, t.recordId),
      tenantIsolation('quick_person_log'),
    ],
  )
  .enableRLS();
