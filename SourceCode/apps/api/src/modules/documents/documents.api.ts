import { type AccessLevel, eventName } from '@ccwis/contracts';
import type { FieldCommit, FieldRecord } from '../../common/field-work.js';
import type { ActorContext, Tx } from '../../infrastructure/unit-of-work.js';
import type { Principal } from '../platform/platform.api.js';
import { type PersonMergeHandler, repointHandler } from '../../common/person-repoint.js';

/** Public contract of the `documents` module (engineering-standard §6.6; data model `document`). */
export interface DocumentView {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly categoryKey: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly contentType: string;
  readonly scanStatus: 'pending' | 'clean' | 'infected' | 'failed';
  /** Increment 68: the SHA-256 of the stored file, once the upload is completed. */
  readonly sha256?: string | null;
  /** Increment 161: the file version the document shows (the newest completed one). */
  readonly currentVersion?: number;
  /** Increment 161: the category's index field values (`documents.index-fields`). */
  readonly indexFields?: Readonly<Record<string, unknown>>;
  readonly links: Readonly<Record<string, string>>;
}

/** Increment 161: an index field of a document category (decision table `documents.index-fields`). */
export interface IndexFieldDefinition {
  readonly field: string;
  readonly label: string;
  readonly type: 'date' | 'text' | 'code' | 'persons' | 'keywords';
  readonly required: boolean;
  /** For type `code`: the code table of its values. */
  readonly codeTable: string | null;
}
export const INDEX_FIELDS_TABLE = 'documents.index-fields';

/** Increment 161: a legal hold as the documents panel shows it. */
export interface LegalHoldView {
  readonly id: string;
  readonly version: number;
  readonly scope: 'document' | 'subject';
  readonly documentId: string | null;
  readonly subjectType: string | null;
  readonly subjectId: string | null;
  /** The reason, only for those who may place and release holds (`documents.legal-hold.use`). */
  readonly reason: string | null;
  readonly placedAt: string;
  readonly placedBy: string;
}

/**
 * Increment 161: a module whose records bind a document version (e-signature envelopes) says so;
 * a bound document is never deleted, and its bound version never changes (the version is
 * superseded by a new version instead). Registered at start-up, as the subject access checkers.
 */
export interface DocumentBindingChecker {
  /** Why the document cannot be deleted (for example "It is part of an e-signature envelope"), or null. */
  bindingOf(tx: Tx, documentId: string): Promise<string | null>;
}
export interface DocumentBindingRegistry {
  register(checker: DocumentBindingChecker): void;
}
export const DOCUMENT_BINDINGS = Symbol('DOCUMENT_BINDINGS');

/** Increment 161: legal holds for other modules (retention and expungement are suspended by one). */
export interface LegalHolds {
  /** An active hold on the record's documents (scope subject). */
  subjectHeld(tx: Tx, subjectType: string, subjectId: string): Promise<boolean>;
}
export const LEGAL_HOLDS = Symbol('LEGAL_HOLDS');

export interface UploadTicket {
  readonly document: DocumentView;
  /** Short-lived signed URL; the browser uploads straight to the object store (never through the API). */
  readonly uploadUrl: string;
  readonly expiresInSeconds: number;
}

/** The body of an upload request (POST /documents/upload-requests), checked by the caller. */
export interface UploadRequest {
  readonly categoryKey: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly title: string;
  readonly contentType: (typeof ALLOWED_CONTENT_TYPES)[number] | (typeof FIELD_MEDIA_TYPES)[number];
  readonly sizeBytes: number;
  readonly indexFields?: Record<string, unknown> | undefined;
}

/** C7: an upload in parts: each part's size (the last may be smaller), how many, and those stored. */
export interface MultipartState {
  readonly partBytes: number;
  readonly partCount: number;
  readonly uploaded: readonly number[];
}
export interface PartUrls {
  readonly urls: readonly { readonly partNumber: number; readonly url: string }[];
  readonly expiresInSeconds: number;
}

/** A completed first upload (the version's hash, true size and scan verdict). */
export interface CompletedUpload {
  readonly id: string;
  readonly versionNumber: number;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly scanStatus: string;
}

/**
 * Uploads from the CCWIS Field mobile app (technical documentation §6.6, §9 and C7). The same rules
 * as the web's upload request and completion, plus what an offline device needs: the document id
 * is the one the device made (a resent request never makes a second document); a fresh URL for an
 * upload that has not completed; and completion checked against the SHA-256 the device declared, so
 * a completion sent again after a lost response counts as done when the stored hash is the same.
 */
export interface FieldDocuments {
  requestUpload(
    actor: ActorContext,
    permissions: Permissions,
    input: UploadRequest,
    documentId: string,
  ): Promise<UploadTicket>;
  freshUploadUrl(
    actor: ActorContext,
    documentId: string,
  ): Promise<{ uploadUrl: string; expiresInSeconds: number }>;
  complete(actor: ActorContext, documentId: string, expectedSha256: string): Promise<CompletedUpload>;
  /** C7 (MOB-ATT-06): starts or resumes an upload in parts; which parts the store already holds. */
  multipart(actor: ActorContext, documentId: string): Promise<MultipartState>;
  /** C7: signed URLs for parts of an upload in parts. */
  partUrls(actor: ActorContext, documentId: string, partNumbers: readonly number[]): Promise<PartUrls>;
  /**
   * C20 (MOB-ATT-07): marks, a label and a comment beside a completed photo, which never changes;
   * the annotation id is the device's. `commit` records the device command in the same transaction.
   */
  annotate(
    actor: ActorContext,
    principal: Principal,
    annotationId: string,
    payload: unknown,
    commit: FieldCommit,
  ): Promise<FieldRecord>;
}
export const FIELD_DOCUMENTS = Symbol('FIELD_DOCUMENTS');

export const DOCUMENT_EVENTS = {
  uploadRequested: eventName('documents', 'Document', 'UploadRequested'),
  scanned: eventName('documents', 'Document', 'Scanned'),
  /** Increment 161. */
  versionAdded: eventName('documents', 'Document', 'VersionAdded'),
  deleted: eventName('documents', 'Document', 'Deleted'),
  legalHoldPlaced: eventName('documents', 'LegalHold', 'Placed'),
  legalHoldReleased: eventName('documents', 'LegalHold', 'Released'),
} as const;

/** Increment 161: documents permissions beyond the platform's read and upload. */
export const DOCUMENT_PERMISSIONS = {
  legalHold: 'documents.legal-hold.use',
  delete: 'documents.document.delete',
} as const;

/** Content types accepted for upload; anything else is refused before a URL is issued. */
export const ALLOWED_CONTENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/**
 * C7 (CCWIS Field mobile app, MOB-ATT-01, MOB-ATT-02, MOB-VIS-08): the video and audio the app
 * records, accepted from the app's uploads within MAX_UPLOAD_BYTES (the app records 720p video up to
 * that size). ClamAV scans them before download, as any file.
 */
export const FIELD_MEDIA_TYPES = ['video/mp4', 'video/quicktime', 'audio/mp4'] as const;

/** A document's facts for other modules (increment 68): e-signature binds to the hash. */
export interface DocumentFacts {
  readonly id: string;
  readonly title: string;
  /** Increment 201: the category (an assessment's required-documents checklist checks it). */
  readonly categoryKey?: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly sha256: string | null;
  readonly scanStatus: 'pending' | 'clean' | 'infected' | 'failed';
  readonly completed: boolean;
  /** Increment 161: the version `sha256` belongs to (the current one). */
  readonly currentVersion: number;
}
export interface DocumentDirectory {
  facts(tx: Tx, id: string): Promise<DocumentFacts>;
  /** Increment 154: the ids of a record's documents (not deleted). */
  idsFor(tx: Tx, subjectType: string, subjectId: string): Promise<string[]>;
  /**
   * Re-reads the stored file and compares it with the recorded hash. Increment 161: with `sha256`,
   * the version of the document with that hash (an envelope's version), which must also be clean.
   */
  verify(tx: Tx, id: string, sha256?: string): Promise<boolean>;
  /** Increment 161: the number of the document's version with this hash, or null. */
  versionOf(tx: Tx, id: string, sha256: string): Promise<number | null>;
}
export const DOCUMENT_DIRECTORY = Symbol('DOCUMENT_DIRECTORY');

/**
 * Increment 140 (access follow-ups, part 2): a record's documents are read only by those who may
 * read the record. Documents does not know the records, so each owning module registers a checker
 * for its subject types at start-up (dependency inversion, as the approval registry). A subject
 * type without a checker is refused.
 */
export type Permissions = ReadonlyMap<string, AccessLevel> | undefined;
export interface SubjectAccessChecker {
  readonly subjectTypes: readonly string[];
  /**
   * Throws a `ForbiddenError` (or `NotFoundError`) when `tx.actor` may not read the record, applying
   * the record's own read rule (module read permission, assignment, data scope, restricted, sealed).
   */
  assertCanRead(tx: Tx, subjectId: string, permissions: Permissions): Promise<void>;
  /**
   * Increment 269 (GAP1-22): optional; throws when a file may not be added to the record now (a
   * guardianship application takes its signed copy only after it was sent for approval).
   */
  assertCanAttach?(tx: Tx, subjectId: string): Promise<void>;
}
export interface SubjectAccessRegistry {
  register(checker: SubjectAccessChecker): void;
}
export const SUBJECT_ACCESS_REGISTRY = Symbol('SUBJECT_ACCESS_REGISTRY');

/** The subject access rule for other modules (global search trims its hits with it). */
export interface SubjectAccess {
  assertCanRead(tx: Tx, subjectType: string, subjectId: string, permissions: Permissions): Promise<void>;
  /** As `assertCanRead`, answering false instead of throwing a refusal or "not found". */
  canRead(tx: Tx, subjectType: string, subjectId: string, permissions: Permissions): Promise<boolean>;
  /** Increment 162: whether a read rule is registered for the subject type. */
  handles(subjectType: string): boolean;
  /** The document exists, its category is readable and its subject is readable. */
  canReadDocument(tx: Tx, documentId: string, permissions: Permissions): Promise<boolean>;
}
export const SUBJECT_ACCESS = Symbol('SUBJECT_ACCESS');

/** Subject types of the records documents attach to (the web's documents panels use these). */
export const DOCUMENT_SUBJECTS = {
  report: 'intake.report',
  investigation: 'investigation.case',
  serviceCase: 'casework.service-case',
  person: 'person.person',
  /** Increment 150 (CJAMS Documents on a contact note): the note's case read rule applies. */
  investigationContact: 'investigation.contact',
  serviceCaseContact: 'casework.contact',
  /** Increment 184 (CJAMS hospitalization Documents, OOH-51): the arrangement's case read rule applies. */
  livingArrangement: 'casework.living-arrangement',
  /** Increment 186 (FD 14 image 8 documents grid, FIN-PA-14): receipts and invoices of a PA payment. */
  purchasePayment: 'finance.pa-payment',
  /** Increment 187 (FD 14 image 2 Documents tab, FIN-AR-32): a provider's accounts receivable. */
  providerAccount: 'finance.provider-account',
  /** Increment 238 (part B13 Add files): invoices and receipts of a saved purchase authorization. */
  purchaseAuthorization: 'finance.purchase-authorization',
  /**
   * Increment 269 (GAP1-22): the guardianship application's signed copy and attachments; the case's
   * read rule applies, and files are accepted only after the application was sent for approval.
   */
  gapApplication: 'casework.gap-application',
  /** Increment 274 (GAP1-33, GAP1-36): the signed guardianship agreement, after it is sent. */
  subsidyAgreement: 'finance.subsidy-agreement',
} as const;

/**
 * Increment 158 (F5, person merge): documents filed on a person move to the survivor (documents of a
 * person's education record follow that record). Registered by the person module, which documents
 * cannot import; the re-point runs on this module's own table.
 */
export const documentSubjectMergeHandler = (): PersonMergeHandler =>
  repointHandler('documents', [
    {
      table: 'documents.document',
      column: 'subject_id',
      label: 'document',
      softDelete: true,
      where: { subject_type: DOCUMENT_SUBJECTS.person },
    },
    // Increment 161: the people a document is about (index field) and holds placed on a person.
    {
      table: 'documents.document',
      column: 'about_person_ids',
      label: 'document',
      array: true,
      softDelete: true,
    },
    {
      table: 'documents.legal_hold',
      column: 'subject_id',
      label: 'legal hold',
      where: { subject_type: DOCUMENT_SUBJECTS.person },
    },
  ]);
