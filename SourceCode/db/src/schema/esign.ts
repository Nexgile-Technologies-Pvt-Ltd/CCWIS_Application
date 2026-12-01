import { boolean, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { document } from './documents.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `esign` (Minnesota RFP flow `mn-wf-esignature`; FR1.29, FR6.57, FR8.33, FR8.185, FR9.56;
 * increment 69; D-1 native signature capture, D-3 typed and drawn). An envelope binds one fixed
 * document (its SHA-256 at creation) to one child (FR8.33) on a case; its signers sign in order;
 * the supervisor executes it; the executed document is filed and cannot change.
 */
export const esignSchema = pgSchema('esign');

export const signatureEnvelope = esignSchema
  .table(
    'signature_envelope',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      childPersonId: uuid('child_person_id').notNull(),
      documentId: uuid('document_id')
        .notNull()
        .references(() => document.id),
      /** The document's hash when the envelope was made; every signature checks it. */
      documentSha256: text('document_sha256').notNull(),
      title: text('title').notNull(),
      /** draft | out-for-signature | signed | executed | voided */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      sentAt: timestamp('sent_at', { withTimezone: true }),
      executedAt: timestamp('executed_at', { withTimezone: true }),
      executedBy: uuid('executed_by'),
      voidReason: text('void_reason'),
      decisionNote: text('decision_note'),
    },
    () => [tenantIsolation('signature_envelope')],
  )
  .enableRLS();

export const signature = esignSchema
  .table(
    'signature',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      envelopeId: uuid('envelope_id')
        .notNull()
        .references(() => signatureEnvelope.id),
      /** Signing order: 1 signs first. */
      position: integer('position').notNull(),
      /** Code value (signer-role): parent, youth, caregiver, worker, other. */
      role: text('role').notNull(),
      name: text('name').notNull(),
      personId: uuid('person_id'),
      /** Code value (signature-delivery): in-person, portal, email. */
      delivery: text('delivery').notNull(),
      /** pending | signed | declined */
      status: text('status').notNull(),
      /** typed | drawn */
      method: text('method'),
      typedName: text('typed_name'),
      /** A drawn signature, as a PNG data URL (D-3). */
      drawnImage: text('drawn_image'),
      /** Code value (signature-identity-check): photo-id, known-to-worker, portal-login, one-time-code. */
      identityCheck: text('identity_check'),
      attested: boolean('attested'),
      /** The document hash the signer signed. */
      signedSha256: text('signed_sha256'),
      signedAt: timestamp('signed_at', { withTimezone: true }),
      /** The worker who captured an in-person signature. */
      capturedBy: uuid('captured_by'),
      declineReason: text('decline_reason'),
    },
    () => [tenantIsolation('signature')],
  )
  .enableRLS();
