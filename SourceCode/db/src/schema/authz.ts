import { boolean, date, pgSchema, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';
import { agency, orgUnit } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `authz`: users, roles, permissions and data scope (data model §2.1; phase 2 §4.2).
 * Default is deny: a permission row grants; anything without one is `none`.
 * Users authenticate in Keycloak; the product stores the identity-provider subject, never a password.
 * `user` is a reserved word in PostgreSQL, so the data model's `user` entity is `app_user`.
 */
export const authz = pgSchema('authz');

export const accessLevel = authz.enum('access_level', ['none', 'read', 'use', 'full']);
export const dataScope = authz.enum('data_scope', ['own', 'unit', 'county', 'agency']);
export const userStatus = authz.enum('user_status', ['active', 'suspended', 'retired']);

export const appUser = authz
  .table(
    'app_user',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      subject: text('subject').notNull(),
      displayName: text('display_name').notNull(),
      email: text('email').notNull(),
      status: userStatus('status').notNull().default('active'),
      homeOrgUnitId: uuid('home_org_unit_id').references(() => orgUnit.id),
      /** Increment 222 (Q12): the optional work phone and extension, for assessment pre-fill. */
      phone: text('phone'),
      phoneExtension: text('phone_extension'),
    },
    (t) => [uniqueIndex('app_user_subject_uq').on(t.agencyId, t.subject), tenantIsolation('app_user')],
  )
  .enableRLS();

export const role = authz
  .table(
    'role',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      key: text('key').notNull(),
      name: text('name').notNull(),
      portal: boolean('portal').notNull().default(false),
    },
    (t) => [uniqueIndex('role_key_uq').on(t.agencyId, t.key), tenantIsolation('role')],
  )
  .enableRLS();

/** A grant of a permission key (module.resource.action) to a role, at an access level and data scope. */
export const rolePermission = authz
  .table(
    'role_permission',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      roleId: uuid('role_id')
        .notNull()
        .references(() => role.id),
      permissionKey: text('permission_key').notNull(),
      level: accessLevel('level').notNull(),
      scope: dataScope('scope').notNull().default('agency'),
    },
    (t) => [
      uniqueIndex('role_permission_uq').on(t.roleId, t.permissionKey),
      tenantIsolation('role_permission'),
    ],
  )
  .enableRLS();

export const userRole = authz
  .table(
    'user_role',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id')
        .notNull()
        .references(() => appUser.id),
      roleId: uuid('role_id')
        .notNull()
        .references(() => role.id),
      orgUnitId: uuid('org_unit_id').references(() => orgUnit.id),
      effectiveFrom: date('effective_from').notNull(),
      effectiveTo: date('effective_to'),
    },
    () => [tenantIsolation('user_role')],
  )
  .enableRLS();
