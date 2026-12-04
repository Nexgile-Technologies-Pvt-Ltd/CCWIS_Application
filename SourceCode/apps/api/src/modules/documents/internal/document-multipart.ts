import { ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { document, documentVersion } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import type { MultipartState, PartUrls } from '../documents.api.js';
import { URL_TTL_SECONDS } from './document-uploads.js';
import { OBJECT_STORE, type ObjectStore } from './object-store.js';

/** Each part but the last is this size: the object store's smallest (S3: 5 MiB). */
export const PART_BYTES = 5 * 1024 * 1024;
/** The object store's most parts in one upload (S3). */
const MAX_PARTS = 10_000;
/** Part URLs given in one request. */
const URLS_PER_REQUEST = 20;

type Version = typeof documentVersion.$inferSelect;

/**
 * Resumable uploads for large files from the CCWIS Field mobile app (technical documentation §6.6
 * step 4, C7; MOB-ATT-06). A first upload that has not completed may arrive in parts: the device
 * asks which parts the object store already holds and sends the rest, so a broken upload resumes
 * from the last confirmed part instead of from byte zero. Only the uploader asks, as for a fresh
 * upload URL. Completion joins the parts, then checks the size and the SHA-256 as for any upload.
 */
@Injectable()
export class DocumentMultipart {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore,
  ) {}

  /** Starts the multipart upload once, and says which parts the store holds. */
  start(actor: ActorContext, id: string): Promise<MultipartState> {
    return this.uow.run(actor, async (tx) => {
      const v = await this.openVersion(tx, actor, id, true);
      const partCount = Math.max(1, Math.ceil((v.sizeBytes ?? 0) / PART_BYTES));
      if (partCount > MAX_PARTS)
        throw new ValidationError('The file is too large to upload in parts.', [
          { field: 'sizeBytes', code: 'TOO_LARGE', message: 'This file is too large.' },
        ]);
      let uploadId = v.multipartUploadId;
      if (!uploadId) {
        uploadId = await this.store.startMultipart(v.objectKey, v.contentType);
        await tx.db
          .update(documentVersion)
          .set({
            multipartUploadId: uploadId,
            version: v.version + 1,
            updatedBy: actor.userId,
            updatedAt: tx.now,
          })
          .where(eq(documentVersion.id, v.id));
        await tx.audit({
          action: 'document.multipart-started',
          entityType: 'documents.document',
          entityId: id,
          after: { partCount },
        });
      }
      const held = await this.store.listParts(v.objectKey, uploadId);
      return {
        partBytes: PART_BYTES,
        partCount,
        uploaded: held.filter((p) => p.partNumber <= partCount).map((p) => p.partNumber),
      };
    });
  }

  /** Signed URLs for the parts named, at most 20 at a time. */
  partUrls(actor: ActorContext, id: string, partNumbers: readonly number[]): Promise<PartUrls> {
    return this.uow.run(actor, async (tx) => {
      const v = await this.openVersion(tx, actor, id, false);
      if (!v.multipartUploadId)
        throw new ValidationError('Start the upload in parts first.', [
          { field: 'documentId', code: 'NOT_STARTED', message: 'Start the upload in parts first.' },
        ]);
      const partCount = Math.max(1, Math.ceil((v.sizeBytes ?? 0) / PART_BYTES));
      const wanted = [...new Set(partNumbers)];
      if (
        !wanted.length ||
        wanted.length > URLS_PER_REQUEST ||
        wanted.some((n) => !Number.isInteger(n) || n < 1 || n > partCount)
      )
        throw new ValidationError(`Name 1 to ${URLS_PER_REQUEST} parts between 1 and ${partCount}.`, [
          { field: 'partNumbers', code: 'INVALID', message: `Parts are numbered 1 to ${partCount}.` },
        ]);
      const urls = [];
      for (const partNumber of wanted)
        urls.push({
          partNumber,
          url: await this.store.presignPart(v.objectKey, v.multipartUploadId, partNumber, URL_TTL_SECONDS),
        });
      return { urls, expiresInSeconds: URL_TTL_SECONDS };
    });
  }

  /**
   * At completion: joins the parts of an upload made in parts (nothing to do otherwise). Every part
   * must be there; a missing one is refused so the device sends it.
   */
  assemble(actor: ActorContext, id: string): Promise<void> {
    return this.uow.run(actor, async (tx) => {
      const v = await this.firstVersion(tx, id);
      if (!v?.multipartUploadId || v.completedAt) return;
      const partCount = Math.max(1, Math.ceil((v.sizeBytes ?? 0) / PART_BYTES));
      const parts = (await this.store.listParts(v.objectKey, v.multipartUploadId)).filter(
        (p) => p.partNumber <= partCount,
      );
      const missing = partCount - parts.length;
      if (missing > 0)
        throw new ValidationError('Some parts of the file have not been uploaded yet.', [
          { field: 'documentId', code: 'PARTS_MISSING', message: `${missing} part(s) still to upload.` },
        ]);
      await this.store.completeMultipart(v.objectKey, v.multipartUploadId, parts);
      await tx.db
        .update(documentVersion)
        .set({ multipartUploadId: null, version: v.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(documentVersion.id, v.id));
    });
  }

  /** Version 1 of a document that is not deleted, for its uploader, not completed; locked when asked. */
  private async openVersion(tx: Tx, actor: ActorContext, id: string, lock: boolean): Promise<Version> {
    const [row] = await tx.db
      .select({ id: document.id })
      .from(document)
      .where(and(eq(document.id, id), isNull(document.deletedAt)));
    const v = row ? await this.firstVersion(tx, id, lock) : undefined;
    if (!v) throw new NotFoundError('Document not found.');
    if (v.createdBy !== actor.userId)
      throw new ForbiddenError('Only the person who uploaded the document sends its parts.');
    if (v.completedAt) throw new ValidationError('This upload is already complete.', []);
    return v;
  }

  private async firstVersion(tx: Tx, id: string, lock = false): Promise<Version | undefined> {
    const q = tx.db
      .select()
      .from(documentVersion)
      .where(and(eq(documentVersion.documentId, id), eq(documentVersion.number, 1)));
    const [v] = lock ? await q.for('update') : await q;
    return v;
  }
}
