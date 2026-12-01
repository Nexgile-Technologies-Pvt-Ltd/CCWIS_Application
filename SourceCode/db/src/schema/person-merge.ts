import { index, jsonb, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';
import { person, personSchema } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Increment 158 (F5): a person merge, from the request to the merge and an unmerge. `moves` lists
 * every row each module re-pointed and every duplicate it retired, so an unmerge restores them
 * exactly (in reverse order).
 */
export const personMerge = personSchema
  .table(
    'person_merge',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      survivorId: uuid('survivor_id')
        .notNull()
        .references(() => person.id),
      mergedId: uuid('merged_id')
        .notNull()
        .references(() => person.id),
      /** requested | returned | merged | unmerged */
      status: text('status').notNull(),
      reason: text('reason').notNull(),
      requestedBy: uuid('requested_by').notNull(),
      requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
      /** The supervisor chosen by the requesting caseworker (the approval goes to them). */
      requestedTo: uuid('requested_to'),
      decisionNote: text('decision_note'),
      mergedBy: uuid('merged_by'),
      mergedAt: timestamp('merged_at', { withTimezone: true }),
      unmergeReason: text('unmerge_reason'),
      unmergedBy: uuid('unmerged_by'),
      unmergedAt: timestamp('unmerged_at', { withTimezone: true }),
      moves: jsonb('moves').notNull().default([]),
    },
    (t) => [
      index('person_merge_survivor_idx').on(t.survivorId),
      index('person_merge_merged_idx').on(t.mergedId),
      tenantIsolation('person_merge'),
    ],
  )
  .enableRLS();
