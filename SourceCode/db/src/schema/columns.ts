import { integer, jsonb, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../ids.js';

/** DM2: id, who/when created and updated, optimistic-lock version. */
export const standardColumns = {
  id: uuid('id')
    .primaryKey()
    .$defaultFn(() => uuidv7()),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').notNull(),
  version: integer('version').notNull().default(0),
};

/**
 * Increment 150 (CJAMS contact notes, on the CPS case and the service case): contact ID, travel
 * time, people not on the case, source, the rich-text note (the narrative keeps its plain text) and
 * the pin on the notes list.
 */
export const contactNoteColumns = (source: 'cps' | 'service-case') => ({
  contactNumber: text('contact_number'),
  travelMinutes: integer('travel_minutes'),
  otherPersons: jsonb('other_persons').$type<{ name: string; role?: string }[]>().notNull().default([]),
  source: text('source').notNull().default(source),
  notesRich: jsonb('notes_rich'),
  pinnedAt: timestamp('pinned_at', { withTimezone: true }),
  pinnedBy: uuid('pinned_by'),
});

/** DM8: soft delete everywhere except audit. */
export const softDelete = {
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
};
