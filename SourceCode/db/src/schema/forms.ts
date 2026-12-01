import { boolean, date, index, integer, numeric, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `forms`: typed answers under a versioned form definition (DM6, PR9). Never a JSON blob:
 * one row per answered field, typed, so reporting, rules and federal extracts can read them.
 */
export const formsSchema = pgSchema('forms');

export const formResponse = formsSchema
  .table(
    'form_response',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      formKey: text('form_key').notNull(),
      formVersion: integer('form_version').notNull(),
      subjectType: text('subject_type').notNull(),
      subjectId: uuid('subject_id').notNull(),
      completedBy: uuid('completed_by'),
      completedAt: timestamp('completed_at', { withTimezone: true }),
    },
    (t) => [
      index('form_response_subject_idx').on(t.subjectType, t.subjectId),
      tenantIsolation('form_response'),
    ],
  )
  .enableRLS();

export const formResponseItem = formsSchema
  .table(
    'form_response_item',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      responseId: uuid('response_id')
        .notNull()
        .references(() => formResponse.id),
      fieldKey: text('field_key').notNull(),
      valueText: text('value_text'),
      valueNumber: numeric('value_number'),
      valueDate: date('value_date'),
      valueBool: boolean('value_bool'),
    },
    (t) => [index('form_response_item_response_idx').on(t.responseId), tenantIsolation('form_response_item')],
  )
  .enableRLS();
