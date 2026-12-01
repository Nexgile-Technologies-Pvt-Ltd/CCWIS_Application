import { sql } from 'drizzle-orm';
import { pgPolicy, uuid } from 'drizzle-orm/pg-core';

/** Row predicate for ADR-0007: the row's tenant column equals the transaction's `app.tenant_id`. */
export const tenantPredicate = (column: string) =>
  sql.raw(`${column} = nullif(current_setting('app.tenant_id', true), '')::uuid`);

/** DM1: tenant column. */
export const agencyIdColumn = () => uuid('agency_id').notNull();

/** One RLS policy per table, named `<table>_tenant_isolation`, filtering reads and writes. */
export const tenantIsolation = (table: string, column = 'agency_id') =>
  pgPolicy(`${table}_tenant_isolation`, {
    for: 'all',
    using: tenantPredicate(column),
    withCheck: tenantPredicate(column),
  });
