import { date, integer, jsonb, text, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, removalEpisode, serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * A youth's annual credit check (42 U.S.C. 675(5)(I); Minnesota RFP flow `mn-wf-youth-credit-report`,
 * FR4.178–FR4.207; increment 51): found eligible (14 or older in care, none in the last year),
 * identity validated (an SSN on file, or another verification), submitted in a batch to the three
 * bureaus, the results recorded per bureau, then reviewed with the youth and disputes noted.
 */
export const creditCheck = caseworkSchema
  .table(
    'credit_check',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      personId: uuid('person_id')
        .notNull()
        .references(() => person.id),
      removalId: uuid('removal_id')
        .notNull()
        .references(() => removalEpisode.id),
      /** blocked | validated | submitted | received | reviewed */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** ssn | alternative */
      identityMethod: text('identity_method'),
      identityNote: text('identity_note'),
      batchId: uuid('batch_id'),
      submittedOn: date('submitted_on'),
      /** [{ bureau, outcome: no-record | record | failed, receivedOn, note }] */
      results: jsonb('results').notNull().default([]),
      reviewedOn: date('reviewed_on'),
      reviewNote: text('review_note'),
      disputeFiledOn: date('dispute_filed_on'),
      disputeNote: text('dispute_note'),
    },
    () => [tenantIsolation('credit_check')],
  )
  .enableRLS();
