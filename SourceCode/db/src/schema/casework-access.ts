import { text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Read access to a case for a purpose outside its assignment (increment 63, Q52-2): a QA review
 * cycle grants its sampled cases while the cycle is open. A user reads the case only when they also
 * hold the grant's capability (role-based, so an agency decides who). Grants are revoked, never
 * deleted, when the purpose ends.
 */
export const caseAccessGrant = caseworkSchema
  .table(
    'case_access_grant',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      /** qa-review */
      purpose: text('purpose').notNull(),
      /** The record that granted it, e.g. the QA cycle. */
      referenceId: uuid('reference_id').notNull(),
      /** The capability a user needs to use the grant, e.g. casework.case.qa-read. */
      capability: text('capability').notNull(),
      revokedAt: timestamp('revoked_at', { withTimezone: true }),
    },
    () => [tenantIsolation('case_access_grant')],
  )
  .enableRLS();
