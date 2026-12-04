import { sql } from 'drizzle-orm';
import {
  bigint,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `documents` (data model §2.6 `document`; engineering-standard §6.6). Files live in the
 * object store under an opaque key; this table holds metadata. Category access is a permission
 * (`documents.<category>.read|use`) checked on every access.
 */
export const documents = pgSchema('documents');

export const documentSource = documents.enum('document_source', ['uploaded', 'generated', 'signed']);
export const scanStatus = documents.enum('scan_status', ['pending', 'clean', 'infected', 'failed']);

export const documentCategory = documents
  .table(
    'document_category',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      key: text('key').notNull(),
      label: text('label').notNull(),
      retentionClass: text('retention_class').notNull(),
    },
    (t) => [uniqueIndex('document_category_uq').on(t.agencyId, t.key), tenantIsolation('document_category')],
  )
  .enableRLS();

export const document = documents
  .table(
    'document',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      categoryId: uuid('category_id')
        .notNull()
        .references(() => documentCategory.id),
      subjectType: text('subject_type').notNull(),
      subjectId: uuid('subject_id').notNull(),
      title: text('title').notNull(),
      contentType: text('content_type').notNull(),
      sizeBytes: bigint('size_bytes', { mode: 'number' }),
      objectKey: text('object_key').notNull(),
      sha256: text('sha256'),
      source: documentSource('source').notNull(),
      scanStatus: scanStatus('scan_status').notNull().default('pending'),
      /** Increment 68: when the upload was completed (hashed); the file is fixed from then on. */
      completedAt: timestamp('completed_at', { withTimezone: true }),
      /** Which scanner decided (clamav, dev-skip; none leaves the file pending). */
      scanEngine: text('scan_engine'),
      scannedAt: timestamp('scanned_at', { withTimezone: true }),
      /**
       * Increment 161: the index fields of the document's category (`documents.index-fields`), e.g.
       * document date, received from, document type, the people it is about, keywords.
       */
      indexFields: jsonb('index_fields').$type<Record<string, unknown>>().notNull().default({}),
      /** The people the index fields name (fields of type `persons`): a person's hold covers them. */
      aboutPersonIds: uuid('about_person_ids')
        .array()
        .notNull()
        .default(sql`'{}'::uuid[]`),
      /** Increment 161: the version whose file this row points at (the newest completed version). */
      currentVersion: integer('current_version').notNull().default(1),
      /** Increment 161: why the document was deleted, and when retention purged it (audited). */
      deleteReason: text('delete_reason'),
      purgedAt: timestamp('purged_at', { withTimezone: true }),
    },
    (t) => [uniqueIndex('document_object_key_uq').on(t.objectKey), tenantIsolation('document')],
  )
  .enableRLS();

/**
 * C20 (CCWIS Field mobile app, MOB-ATT-07): marks, a label and a comment drawn on a photo, kept
 * beside the original file, which never changes. The id is the one the app made; a later save of
 * the same annotation replaces its marks and raises its version. Marks are fractions (0 to 1) of
 * the photo's width and height: `{ kind: path | arrow | ellipse, … }` (API contract §9).
 */
export const documentAnnotation = documents
  .table(
    'document_annotation',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      documentId: uuid('document_id')
        .notNull()
        .references(() => document.id),
      shapes: jsonb('shapes').notNull().default([]),
      label: text('label'),
      comment: text('comment'),
    },
    (t) => [
      index('document_annotation_document_idx').on(t.documentId),
      tenantIsolation('document_annotation'),
    ],
  )
  .enableRLS();

/**
 * Increment 161: every version of a document's file. Version 1 is the first upload; a new version
 * supersedes the one before and never replaces it: each keeps its own object, hash and scan, and an
 * e-signature envelope keeps pointing at the version (hash) it was made for. The document row
 * mirrors its current (newest completed) version.
 */
export const documentVersion = documents
  .table(
    'document_version',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      documentId: uuid('document_id')
        .notNull()
        .references(() => document.id),
      number: integer('number').notNull(),
      contentType: text('content_type').notNull(),
      sizeBytes: bigint('size_bytes', { mode: 'number' }),
      objectKey: text('object_key').notNull(),
      sha256: text('sha256'),
      scanStatus: scanStatus('scan_status').notNull().default('pending'),
      scanEngine: text('scan_engine'),
      scannedAt: timestamp('scanned_at', { withTimezone: true }),
      completedAt: timestamp('completed_at', { withTimezone: true }),
      changeNote: text('change_note'),
      /**
       * C7 (CCWIS Field mobile app, MOB-ATT-06): the object store's multipart upload id while a large
       * file arrives in parts; cleared when the parts are assembled at completion.
       */
      multipartUploadId: text('multipart_upload_id'),
    },
    (t) => [
      uniqueIndex('document_version_uq').on(t.documentId, t.number),
      uniqueIndex('document_version_object_key_uq').on(t.objectKey),
      tenantIsolation('document_version'),
    ],
  )
  .enableRLS();

/**
 * Increment 161: a legal hold (model2.json `admin-sealing-legal-hold`; `docs-document-detail`
 * "Legal hold"): on one document, or on every document of a record (a case, a report, a person).
 * While active, a held document cannot be deleted, superseded by a new version, re-indexed or purged
 * by retention. Placed and released with a reason by `documents.legal-hold.use`; both audited.
 */
export const legalHold = documents
  .table(
    'legal_hold',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** document | subject */
      scope: text('scope').notNull(),
      documentId: uuid('document_id').references(() => document.id),
      subjectType: text('subject_type'),
      subjectId: uuid('subject_id'),
      reason: text('reason').notNull(),
      releasedAt: timestamp('released_at', { withTimezone: true }),
      releasedBy: uuid('released_by'),
      releaseReason: text('release_reason'),
    },
    (t) => [
      index('legal_hold_active_idx')
        .on(t.subjectType, t.subjectId)
        .where(sql`released_at is null`),
      tenantIsolation('legal_hold'),
    ],
  )
  .enableRLS();
