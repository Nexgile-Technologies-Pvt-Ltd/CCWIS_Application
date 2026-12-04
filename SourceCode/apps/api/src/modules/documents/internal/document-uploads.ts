import { ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { document, documentCategory, documentVersion } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  DOCUMENT_EVENTS,
  type Permissions,
  type UploadRequest,
  type UploadTicket,
} from '../documents.api.js';
import { toView } from './document-access.js';
import { IndexFieldService } from './index-fields.js';
import { OBJECT_STORE, type ObjectStore } from './object-store.js';
import { SubjectAccessService } from './subject-access.js';

/** How long an upload URL stays valid (increment 68). */
export const URL_TTL_SECONDS = 300;

/**
 * The upload request (increment 68): the document row and its version 1, then a short-lived signed
 * URL the client uploads straight to the object store with (the API never handles file bytes).
 * Shared by POST /documents/upload-requests and the mobile module (technical documentation C7): the
 * phone names the document id it made, so a resent request can never make a second document, and
 * asks for a fresh URL when the first one expired before its upload finished.
 */
@Injectable()
export class DocumentUploads {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly subjects: SubjectAccessService,
    private readonly index: IndexFieldService,
  ) {}

  request(
    actor: ActorContext,
    permissions: Permissions,
    input: UploadRequest,
    documentId?: string,
  ): Promise<UploadTicket> {
    return this.uow.run(actor, async (tx) => {
      await this.subjects.assertCanRead(tx, input.subjectType, input.subjectId, permissions);
      // Increment 269 (GAP1-22): the record may refuse a file for now.
      await this.subjects.assertCanAttach(tx, input.subjectType, input.subjectId);
      if (documentId) {
        const [taken] = await tx.db
          .select({ id: document.id })
          .from(document)
          .where(eq(document.id, documentId));
        if (taken) throw new ValidationError('A document with this id already exists.', []);
      }
      const category = await this.category(tx, input.categoryKey);
      const index = await this.index.clean(tx, input.categoryKey, input.indexFields, permissions);
      const objectKey = `${actor.agencyId}/${randomUUID()}`;
      const [row] = await tx.db
        .insert(document)
        .values({
          ...(documentId ? { id: documentId } : {}),
          agencyId: actor.agencyId,
          categoryId: category.id,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          title: input.title,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          objectKey,
          source: 'uploaded',
          indexFields: index.values,
          aboutPersonIds: index.personIds,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      // Increment 161: the first upload is version 1.
      await tx.db.insert(documentVersion).values({
        agencyId: actor.agencyId,
        documentId: row.id,
        number: 1,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        objectKey,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await tx.audit({
        action: 'document.upload-requested',
        entityType: 'documents.document',
        entityId: row.id,
        after: { ...row, objectKey: undefined },
      });
      await tx.publish({
        name: DOCUMENT_EVENTS.uploadRequested,
        aggregateId: row.id,
        payload: { categoryKey: input.categoryKey },
      });
      const uploadUrl = await this.store.presignUpload(
        row.objectKey,
        row.contentType,
        input.sizeBytes,
        URL_TTL_SECONDS,
      );
      return { document: toView(row, category.key), uploadUrl, expiresInSeconds: URL_TTL_SECONDS };
    });
  }

  /**
   * A fresh URL for a first upload that has not completed (its URL expired, or the upload broke):
   * same document, same object key, same declared type and size. Only the uploader asks for it.
   */
  freshUploadUrl(actor: ActorContext, id: string): Promise<{ uploadUrl: string; expiresInSeconds: number }> {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select()
        .from(document)
        .where(and(eq(document.id, id), isNull(document.deletedAt)));
      if (!row) throw new NotFoundError('Document not found.');
      const [v] = await tx.db
        .select()
        .from(documentVersion)
        .where(and(eq(documentVersion.documentId, id), eq(documentVersion.number, 1)));
      if (!v) throw new NotFoundError('Document not found.');
      if (v.createdBy !== actor.userId)
        throw new ForbiddenError('Only the person who uploaded the document asks for a new upload link.');
      if (v.completedAt) throw new ValidationError('This upload is already complete.', []);
      await tx.audit({
        action: 'document.upload-url-reissued',
        entityType: 'documents.document',
        entityId: id,
      });
      const uploadUrl = await this.store.presignUpload(
        v.objectKey,
        v.contentType,
        v.sizeBytes ?? 0,
        URL_TTL_SECONDS,
      );
      return { uploadUrl, expiresInSeconds: URL_TTL_SECONDS };
    });
  }

  /**
   * The category's row, made from the `document-category` code table on first use (increment 69).
   */
  private async category(tx: Tx, key: string) {
    const [category] = await tx.db
      .select()
      .from(documentCategory)
      .where(and(eq(documentCategory.key, key), isNull(documentCategory.deletedAt)));
    if (category) return category;
    const configured = (await this.codes.values(tx, 'document-category')).find((v) => v.key === key);
    if (!configured) throw new NotFoundError(`Document category "${key}" is not configured`);
    const [created] = await tx.db
      .insert(documentCategory)
      .values({
        agencyId: tx.actor.agencyId,
        key,
        label: configured.label,
        retentionClass: 'case',
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    return created!;
  }
}
