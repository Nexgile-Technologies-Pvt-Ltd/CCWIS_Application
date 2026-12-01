import { date, integer, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `config`: the governed configuration layer (data model §2.2; ADR-0004).
 * Objects are versioned; versions travel in change packages; a package is approved by someone other
 * than its author and then promoted, which makes its versions effective. JSONB is used only for
 * configuration payloads (phase 5 §6.1).
 */
export const config = pgSchema('config');

export const configObjectType = config.enum('config_object_type', [
  'workflow',
  'form',
  'rule',
  'code-table',
  'notification',
  'letter',
  'interface',
  'role',
  'case-type',
  'numbering',
]);
export const ownerScope = config.enum('owner_scope', ['product', 'agency', 'org-unit']);
export const versionStatus = config.enum('version_status', ['draft', 'approved', 'effective', 'retired']);
export const packageStatus = config.enum('package_status', [
  'draft',
  'submitted',
  'approved',
  'returned',
  'promoted',
  'rolled-back',
]);

export const configurationObject = config
  .table(
    'configuration_object',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      type: configObjectType('type').notNull(),
      key: text('key').notNull(),
      ownerScope: ownerScope('owner_scope').notNull().default('agency'),
    },
    (t) => [
      uniqueIndex('configuration_object_uq').on(t.agencyId, t.type, t.key),
      tenantIsolation('configuration_object'),
    ],
  )
  .enableRLS();

export const changePackage = config
  .table(
    'change_package',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      title: text('title').notNull(),
      status: packageStatus('status').notNull().default('draft'),
      /** Version of the change-package workflow definition the package is bound to (ADR-0004). */
      workflowVersion: integer('workflow_version').notNull(),
      submittedBy: uuid('submitted_by'),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      approvedBy: uuid('approved_by'),
      approvedAt: timestamp('approved_at', { withTimezone: true }),
      approvalNote: text('approval_note'),
      promotedAt: timestamp('promoted_at', { withTimezone: true }),
    },
    () => [tenantIsolation('change_package')],
  )
  .enableRLS();

export const configurationVersion = config
  .table(
    'configuration_version',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      objectId: uuid('object_id')
        .notNull()
        .references(() => configurationObject.id),
      changePackageId: uuid('change_package_id')
        .notNull()
        .references(() => changePackage.id),
      versionNo: integer('version_no').notNull(),
      status: versionStatus('status').notNull().default('draft'),
      effectiveFrom: date('effective_from'),
      effectiveTo: date('effective_to'),
      payload: jsonb('payload').notNull(),
    },
    (t) => [
      uniqueIndex('configuration_version_uq').on(t.objectId, t.versionNo),
      tenantIsolation('configuration_version'),
    ],
  )
  .enableRLS();

/**
 * Effective code values (DM7), materialised on promotion from code-table versions so screens and
 * rules read keyed values without parsing payloads. Keys are permanent; labels change by version.
 */
export const codeValue = config
  .table(
    'code_value',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      tableKey: text('table_key').notNull(),
      valueKey: text('value_key').notNull(),
      label: text('label').notNull(),
      sortOrder: integer('sort_order').notNull().default(0),
      effectiveFrom: date('effective_from').notNull(),
      effectiveTo: date('effective_to'),
      federalMapping: jsonb('federal_mapping'),
      sourceVersionId: uuid('source_version_id')
        .notNull()
        .references(() => configurationVersion.id),
    },
    (t) => [
      uniqueIndex('code_value_uq').on(t.agencyId, t.tableKey, t.valueKey, t.effectiveFrom),
      tenantIsolation('code_value'),
    ],
  )
  .enableRLS();
