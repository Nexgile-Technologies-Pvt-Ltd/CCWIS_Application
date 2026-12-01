import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  integer,
  pgPolicy,
  pgSchema,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';

/**
 * Module `platform`: tenant (agency) and organisational units (data model §2.1, ADR-001/002/007).
 * Every row carries agency_id; row-level security filters on `app.tenant_id`, which the API sets
 * per request with SET LOCAL. Without a tenant context a query returns nothing.
 */
export const platform = pgSchema('platform');

export const tenantPredicate = (column: string) =>
  sql.raw(`${column} = nullif(current_setting('app.tenant_id', true), '')::uuid`);

export const agencyType = platform.enum('agency_type', ['state', 'county', 'tribe']);

export const agency = platform
  .table(
    'agency',
    {
      ...standardColumns,
      ...softDelete,
      name: text('name').notNull(),
      type: agencyType('type').notNull(),
      timeZone: text('time_zone').notNull(),
      stateFips: text('state_fips'),
      /**
       * Increment 262: the agency's branding (the tenant branding setting). The logo is a small image
       * as a data URL (PNG, JPEG, WebP or SVG, at most 64 KB), shown at the top left after sign-in;
       * without one the header shows the agency name. The alt text names the agency for screen readers.
       */
      logoDataUrl: text('logo_data_url'),
      logoAlt: text('logo_alt'),
    },
    () => [
      pgPolicy('agency_tenant_isolation', {
        for: 'all',
        using: tenantPredicate('id'),
        withCheck: tenantPredicate('id'),
      }),
    ],
  )
  .enableRLS();

/**
 * Increment 133 (F1): the agency's organisation levels, highest first. An agency without rows uses
 * the product default (state > region > county > office > team). `isAnchor` marks the level that
 * names a user's or case's area (the county by default); `ownsCases` the level cases belong to.
 */
export const orgLevel = platform
  .table(
    'org_level',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: uuid('agency_id')
        .notNull()
        .references(() => agency.id),
      key: text('key').notNull(),
      label: text('label').notNull(),
      rank: integer('rank').notNull(),
      isAnchor: boolean('is_anchor').notNull().default(false),
      ownsCases: boolean('owns_cases').notNull().default(false),
    },
    (t) => [
      uniqueIndex('org_level_agency_key_uq').on(t.agencyId, t.key),
      pgPolicy('org_level_tenant_isolation', {
        for: 'all',
        using: tenantPredicate('agency_id'),
        withCheck: tenantPredicate('agency_id'),
      }),
    ],
  )
  .enableRLS();

export const orgUnit = platform
  .table(
    'org_unit',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: uuid('agency_id')
        .notNull()
        .references(() => agency.id),
      parentId: uuid('parent_id').references((): AnyPgColumn => orgUnit.id),
      /** Increment 133: a key of the agency's org_level (was a fixed enum). */
      level: text('level').notNull(),
      name: text('name').notNull(),
      /**
       * Increment 262: an official code of the unit, for example a county's Census FIPS code
       * (29001); unique per agency and level. Null for units without one (most teams).
       */
      code: text('code'),
    },
    (t) => [
      uniqueIndex('org_unit_code_uq')
        .on(t.agencyId, t.level, t.code)
        .where(sql`${t.code} IS NOT NULL AND ${t.deletedAt} IS NULL`),
      pgPolicy('org_unit_tenant_isolation', {
        for: 'all',
        using: tenantPredicate('agency_id'),
        withCheck: tenantPredicate('agency_id'),
      }),
    ],
  )
  .enableRLS();
