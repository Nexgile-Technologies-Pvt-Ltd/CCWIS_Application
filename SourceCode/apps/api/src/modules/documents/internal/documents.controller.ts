import { ConcurrencyConflictError, ForbiddenError } from '@ccwis/contracts';
import { document, documentCategory } from '@ccwis/db';
import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ALLOWED_CONTENT_TYPES, MAX_UPLOAD_BYTES, type UploadTicket } from '../documents.api.js';
import { OBJECT_STORE, type ObjectStore } from './object-store.js';
import { DocumentPipeline } from './document-pipeline.js';
import { DocumentUploads, URL_TTL_SECONDS } from './document-uploads.js';
import { canUseCategory, SubjectAccessService } from './subject-access.js';
import { assertCategory, DocumentAccess, toView } from './document-access.js';
import { holdView, LegalHoldService } from './legal-holds.js';

const UploadBody = z.object({
  categoryKey: z.string().regex(/^[a-z][a-z0-9-]*$/),
  subjectType: z.string().regex(/^[a-z][a-z0-9_.-]*$/),
  subjectId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  contentType: z.enum(ALLOWED_CONTENT_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  /** Increment 161: the category's index fields (`documents.index-fields`). */
  indexFields: z.record(z.string(), z.unknown()).optional(),
});
export { URL_TTL_SECONDS } from './document-uploads.js';

@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore,
    private readonly pipeline: DocumentPipeline,
    private readonly subjects: SubjectAccessService,
    private readonly access: DocumentAccess,
    private readonly holds: LegalHoldService,
    private readonly uploads: DocumentUploads,
  ) {}

  /** After the browser's upload: hash, size check and virus scan; the file is fixed from then on. */
  @Post(':id/complete')
  @RequirePermission(PERMISSIONS.documentsDocumentUpload, 'use')
  complete(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.pipeline.complete(actor, id);
  }

  /**
   * CPS-039: the browser could not store the file (the store refused it or could not be reached), so
   * the upload is given up: the document that was waiting for it is removed (soft delete, audited)
   * instead of staying "Being checked" for good. Only its uploader, and only before it completed.
   */
  @Post(':id/abandon')
  @RequirePermission(PERMISSIONS.documentsDocumentUpload, 'use')
  abandon(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.uow.run(actor, async (tx) => {
      const { doc } = await this.access.load(tx, id, principal, 'use');
      if (doc.createdBy !== actor.userId || doc.completedAt)
        throw new ForbiddenError('Only an upload of yours that did not finish can be given up.');
      const reason = 'The upload did not finish.';
      await tx.db
        .update(document)
        .set({
          deletedAt: tx.now,
          deleteReason: reason,
          version: doc.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(document.id, id));
      await tx.audit({ action: 'document.upload-abandoned', entityType: 'documents.document', entityId: id });
      return { id, deleted: true };
    });
  }

  @Get('categories')
  @RequirePermission(PERMISSIONS.documentsDocumentRead, 'read')
  categories(@CurrentActor() actor: ActorContext) {
    return this.uow.run(actor, ({ db }) =>
      db
        .select({ key: documentCategory.key, label: documentCategory.label })
        .from(documentCategory)
        .where(isNull(documentCategory.deletedAt))
        .orderBy(asc(documentCategory.label)),
    );
  }

  /**
   * A record's documents (increment 70), newest first, only in the categories the user may read;
   * only for a user who may read the record (increment 140). Increment 161: with their index fields,
   * current version and the legal holds that cover each.
   */
  @Get()
  @RequirePermission(PERMISSIONS.documentsDocumentRead, 'read')
  list(
    @Query('subjectType') subjectType: unknown,
    @Query('subjectId') subjectId: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    const type = parseBody(z.string().regex(/^[a-z][a-z0-9_.-]*$/), subjectType);
    const id = parseBody(z.string().uuid(), subjectId);
    return this.uow.run(actor, async (tx) => {
      await this.subjects.assertCanRead(tx, type, id, principal.permissions);
      const rows = await tx.db
        .select({ doc: document, categoryKey: documentCategory.key })
        .from(document)
        .innerJoin(documentCategory, eq(documentCategory.id, document.categoryId))
        .where(and(eq(document.subjectType, type), eq(document.subjectId, id), isNull(document.deletedAt)))
        .orderBy(desc(document.createdAt))
        .limit(200);
      // CPS-039: a file that never arrived before its upload link expired can never be checked or
      // opened; it is left out rather than shown "Being checked" for good.
      const expired = tx.now.getTime() - URL_TTL_SECONDS * 1000;
      const readable = rows.filter(
        (r) =>
          canUseCategory(principal.permissions, r.categoryKey, 'read') &&
          (r.doc.completedAt !== null || r.doc.createdAt.getTime() > expired),
      );
      const holds = await this.holds.holdsFor(
        tx,
        readable.map((r) => r.doc),
      );
      return readable.map((r) => ({
        ...toView(r.doc, r.categoryKey),
        completed: r.doc.completedAt !== null,
        holds: (holds.get(r.doc.id) ?? []).map((h) => holdView(h, principal.permissions)),
      }));
    });
  }

  @Post('upload-requests')
  @RequirePermission(PERMISSIONS.documentsDocumentUpload, 'use')
  requestUpload(
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ): Promise<UploadTicket> {
    const input = parseBody(UploadBody, body);
    assertCategory(principal, input.categoryKey, 'use');
    return this.uploads.request(actor, principal.permissions, input);
  }

  @Get(':id/download')
  @RequirePermission(PERMISSIONS.documentsDocumentRead, 'read')
  download(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ): Promise<{ url: string; expiresInSeconds: number }> {
    return this.uow.run(actor, async (tx) => {
      const { doc } = await this.access.load(tx, id, principal, 'read');
      if (doc.scanStatus !== 'clean') {
        throw new ConcurrencyConflictError(
          'This document is still being checked for viruses. Try again shortly.',
        );
      }
      await tx.audit({ action: 'document.downloaded', entityType: 'documents.document', entityId: id });
      return {
        url: await this.store.presignDownload(doc.objectKey, URL_TTL_SECONDS),
        expiresInSeconds: URL_TTL_SECONDS,
      };
    });
  }
}
