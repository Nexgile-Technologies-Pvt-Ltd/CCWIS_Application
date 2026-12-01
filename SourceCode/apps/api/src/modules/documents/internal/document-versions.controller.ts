import { ConcurrencyConflictError, NotFoundError } from '@ccwis/contracts';
import { document, documentVersion } from '@ccwis/db';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { assertVersion, parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import {
  ALLOWED_CONTENT_TYPES,
  DOCUMENT_EVENTS,
  DOCUMENT_PERMISSIONS,
  MAX_UPLOAD_BYTES,
} from '../documents.api.js';
import { DocumentBindings } from './bindings.js';
import { DocumentAccess, toView } from './document-access.js';
import { DocumentPipeline } from './document-pipeline.js';
import { URL_TTL_SECONDS } from './documents.controller.js';
import { IndexFieldService } from './index-fields.js';
import { LegalHoldService } from './legal-holds.js';
import { OBJECT_STORE, type ObjectStore } from './object-store.js';

const VersionBody = z.object({
  contentType: z.enum(ALLOWED_CONTENT_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  changeNote: z.string().trim().max(500).optional(),
});
const IndexBody = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  indexFields: z.record(z.string(), z.unknown()),
});
const ReasonBody = z.object({ reason: z.string().trim().min(1).max(1000) });

/**
 * Increment 161 (model2.json `docs-document-detail`: Metadata, Versions, "New version", "Delete
 * (audited)"): a document's index fields, its versions, and its deletion. Every route applies the
 * category and the subject's read rule (`DocumentAccess`, increment 140); changes are refused while
 * a legal hold covers the document. A new version supersedes the current one and never replaces it:
 * earlier versions stay readable by the same rule, and an e-signature envelope keeps its version.
 */
@Controller('documents')
export class DocumentVersionsController {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    private readonly pipeline: DocumentPipeline,
    private readonly access: DocumentAccess,
    private readonly index: IndexFieldService,
    private readonly holds: LegalHoldService,
    private readonly bindings: DocumentBindings,
  ) {}

  /** The index fields of a category (for the upload dialog and the index edit). */
  @Get('index-fields')
  @RequirePermission(PERMISSIONS.documentsDocumentRead, 'read')
  indexFields(@Query('category') category: unknown, @CurrentActor() actor: ActorContext) {
    const key = parseBody(z.string().regex(/^[a-z][a-z0-9-]*$/), category);
    return this.uow.run(actor, (tx) => this.index.definitions(tx, key));
  }

  /** Changes the title and index fields (If-Match: the document's version). */
  @Put(':id/index')
  @RequirePermission(PERMISSIONS.documentsDocumentUpload, 'use')
  updateIndex(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    const expected = parseIfMatch(ifMatch);
    const input = parseBody(IndexBody, body);
    return this.uow.run(actor, async (tx) => {
      const { doc, categoryKey } = await this.access.load(tx, id, principal, 'use');
      assertVersion(doc.version, expected, 'document');
      await this.holds.assertNotHeld(tx, doc, 'change');
      const index = await this.index.clean(tx, categoryKey, input.indexFields, principal.permissions);
      const [updated] = await tx.db
        .update(document)
        .set({
          title: input.title ?? doc.title,
          indexFields: index.values,
          aboutPersonIds: index.personIds,
          version: doc.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(document.id, id), eq(document.version, doc.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this document. Reload it.');
      await tx.audit({
        action: 'document.index-changed',
        entityType: 'documents.document',
        entityId: id,
        before: { title: doc.title, indexFields: doc.indexFields },
        after: { title: updated.title, indexFields: updated.indexFields },
      });
      return toView(updated, categoryKey);
    });
  }

  /** The version history, newest first: who, when, hash, size, scan, and which one is current. */
  @Get(':id/versions')
  @RequirePermission(PERMISSIONS.documentsDocumentRead, 'read')
  versions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.uow.run(actor, async (tx) => {
      const { doc } = await this.access.load(tx, id, principal, 'read');
      const rows = await tx.db
        .select()
        .from(documentVersion)
        .where(eq(documentVersion.documentId, id))
        .orderBy(desc(documentVersion.number));
      const names = await this.users.names(tx, [...new Set(rows.map((r) => r.createdBy))]);
      return rows.map((v) => ({
        number: v.number,
        current: v.number === doc.currentVersion,
        contentType: v.contentType,
        sizeBytes: v.sizeBytes,
        sha256: v.sha256,
        scanStatus: v.scanStatus,
        completed: v.completedAt !== null,
        uploadedAt: v.createdAt.toISOString(),
        uploadedBy: names[v.createdBy] ?? '',
        changeNote: v.changeNote,
      }));
    });
  }

  /** Asks to upload a new version (If-Match optional): refused while the document is held. */
  @Post(':id/versions')
  @RequirePermission(PERMISSIONS.documentsDocumentUpload, 'use')
  requestVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    const input = parseBody(VersionBody, body);
    const expected = ifMatch === undefined ? undefined : parseIfMatch(ifMatch);
    return this.uow.run(actor, async (tx) => {
      const { doc } = await this.access.load(tx, id, principal, 'use');
      assertVersion(doc.version, expected, 'document');
      if (!doc.completedAt)
        throw new ConcurrencyConflictError('Finish the first upload before adding a version.');
      await this.holds.assertNotHeld(tx, doc, 'add a version to');
      const [last] = await tx.db
        .select({ number: documentVersion.number })
        .from(documentVersion)
        .where(eq(documentVersion.documentId, id))
        .orderBy(desc(documentVersion.number))
        .limit(1);
      const number = (last?.number ?? doc.currentVersion) + 1;
      const [row] = await tx.db
        .insert(documentVersion)
        .values({
          agencyId: actor.agencyId,
          documentId: id,
          number,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          objectKey: `${actor.agencyId}/${randomUUID()}`,
          changeNote: input.changeNote || null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'document.version-requested',
        entityType: 'documents.document',
        entityId: id,
        after: { versionNumber: number, contentType: input.contentType, sizeBytes: input.sizeBytes },
      });
      await tx.publish({
        name: DOCUMENT_EVENTS.versionAdded,
        aggregateId: id,
        payload: { versionNumber: number },
      });
      const uploadUrl = await this.store.presignUpload(
        row!.objectKey,
        input.contentType,
        input.sizeBytes,
        URL_TTL_SECONDS,
      );
      return { documentId: id, versionNumber: number, uploadUrl, expiresInSeconds: URL_TTL_SECONDS };
    });
  }

  @Post(':id/versions/:number/complete')
  @RequirePermission(PERMISSIONS.documentsDocumentUpload, 'use')
  completeVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('number', ParseIntPipe) number: number,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.pipeline.completeVersion(actor, id, number);
  }

  /** An earlier (or the current) version, by the same rule as the document; clean scans only. */
  @Get(':id/versions/:number/download')
  @RequirePermission(PERMISSIONS.documentsDocumentRead, 'read')
  downloadVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('number', ParseIntPipe) number: number,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.uow.run(actor, async (tx) => {
      await this.access.load(tx, id, principal, 'read');
      const [v] = await tx.db
        .select()
        .from(documentVersion)
        .where(and(eq(documentVersion.documentId, id), eq(documentVersion.number, number)));
      if (!v) throw new NotFoundError('Document version not found');
      if (v.scanStatus !== 'clean')
        throw new ConcurrencyConflictError(
          'This version is still being checked for viruses. Try again shortly.',
        );
      await tx.audit({
        action: 'document.downloaded',
        entityType: 'documents.document',
        entityId: id,
        after: { versionNumber: number },
      });
      return {
        url: await this.store.presignDownload(v.objectKey, URL_TTL_SECONDS),
        expiresInSeconds: URL_TTL_SECONDS,
      };
    });
  }

  /**
   * Deletes a document (soft delete, reason required, audited; If-Match). Refused while a legal hold
   * covers it or while a record binds it (an e-signature envelope).
   */
  @Delete(':id')
  @RequirePermission(DOCUMENT_PERMISSIONS.delete, 'use')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    const expected = parseIfMatch(ifMatch);
    const { reason } = parseBody(ReasonBody, body);
    return this.uow.run(actor, async (tx) => {
      const { doc } = await this.access.load(tx, id, principal, 'use');
      assertVersion(doc.version, expected, 'document');
      await this.holds.assertNotHeld(tx, doc, 'delete');
      await this.bindings.assertUnbound(tx, id);
      const [deleted] = await tx.db
        .update(document)
        .set({
          deletedAt: tx.now,
          deleteReason: reason,
          version: doc.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(document.id, id), eq(document.version, doc.version)))
        .returning({ id: document.id });
      if (!deleted) throw new ConcurrencyConflictError('Someone else changed this document. Reload it.');
      await tx.audit({
        action: 'document.deleted',
        entityType: 'documents.document',
        entityId: id,
        before: { title: doc.title, currentVersion: doc.currentVersion },
        after: { reason },
      });
      await tx.publish({ name: DOCUMENT_EVENTS.deleted, aggregateId: id, payload: { reason: 'deleted' } });
      return { id, deleted: true };
    });
  }
}
