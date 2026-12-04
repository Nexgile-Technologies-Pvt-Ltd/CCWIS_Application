import { ForbiddenError } from '@ccwis/contracts';
import { Injectable } from '@nestjs/common';
import type { FieldCommit, FieldRecord } from '../../../common/field-work.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import type { Principal } from '../../platform/platform.api.js';
import type {
  CompletedUpload,
  FieldDocuments,
  MultipartState,
  PartUrls,
  Permissions,
  UploadRequest,
  UploadTicket,
} from '../documents.api.js';
import { DocumentAnnotations } from './document-annotations.js';
import { DocumentMultipart } from './document-multipart.js';
import { DocumentPipeline } from './document-pipeline.js';
import { DocumentUploads } from './document-uploads.js';
import { canUseCategory } from './subject-access.js';

/** FIELD_DOCUMENTS (documents.api.ts): the web's upload rules, for the mobile module. */
@Injectable()
export class FieldDocumentsService implements FieldDocuments {
  constructor(
    private readonly uploads: DocumentUploads,
    private readonly pipeline: DocumentPipeline,
    private readonly annotations: DocumentAnnotations,
    private readonly parts: DocumentMultipart,
  ) {}

  requestUpload(
    actor: ActorContext,
    permissions: Permissions,
    input: UploadRequest,
    documentId: string,
  ): Promise<UploadTicket> {
    // The category's own permission, as POST /documents/upload-requests checks it.
    if (!canUseCategory(permissions, input.categoryKey, 'use'))
      throw new ForbiddenError('You do not have access to this document category.');
    return this.uploads.request(actor, permissions, input, documentId);
  }

  freshUploadUrl(actor: ActorContext, documentId: string) {
    return this.uploads.freshUploadUrl(actor, documentId);
  }

  async complete(actor: ActorContext, documentId: string, expectedSha256: string): Promise<CompletedUpload> {
    // C7: an upload made in parts is joined first. Without the device's ledger step: the ledger row
    // belongs to the completion's own transaction, after the size and hash checks.
    const joining = actor.device
      ? { ...actor, device: { ...actor.device, inTransaction: undefined } }
      : actor;
    await this.parts.assemble(joining, documentId);
    const done = await this.pipeline.complete(actor, documentId, expectedSha256);
    return { ...done, scanStatus: String(done.scanStatus) };
  }

  multipart(actor: ActorContext, documentId: string): Promise<MultipartState> {
    return this.parts.start(actor, documentId);
  }

  partUrls(actor: ActorContext, documentId: string, partNumbers: readonly number[]): Promise<PartUrls> {
    return this.parts.partUrls(actor, documentId, partNumbers);
  }

  annotate(
    actor: ActorContext,
    principal: Principal,
    annotationId: string,
    payload: unknown,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    return this.annotations.annotate(actor, principal, annotationId, payload, commit);
  }
}
