import { ValidationError } from '@ccwis/contracts';
import { syncCommand } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { committing, type FieldCommit, type FieldRecord } from '../../../common/field-work.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  ALLOWED_CONTENT_TYPES,
  FIELD_DOCUMENTS,
  FIELD_MEDIA_TYPES,
  type FieldDocuments,
  type UploadRequest,
} from '../../documents/documents.api.js';
import type { Principal } from '../../platform/platform.api.js';
import {
  type CommandResult,
  type Envelope,
  FileAttach,
  FileComplete,
  parseOrRefuse,
} from './command-envelope.js';
import { MobileConfig } from './mobile-config.js';

/** C7: what the app may attach (the web's types, and the video and audio it records). */
const FIELD_TYPES: readonly string[] = [...ALLOWED_CONTENT_TYPES, ...FIELD_MEDIA_TYPES];
const TYPES_ACCEPTED = 'Attach a PDF, JPEG, PNG or DOCX file, an MP4 or MOV video, or M4A audio.';
const megabytes = (bytes: number) => Math.floor(bytes / (1024 * 1024));

/**
 * file.attach and file.complete (technical documentation §6.6, C7): the documents module's upload
 * request and completion with the device's document id. A large file may arrive in parts between
 * the two (POST /mobile/files/:documentId/multipart); completion joins them.
 */
@Injectable()
export class FileCommands {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(FIELD_DOCUMENTS) private readonly documents: FieldDocuments,
    private readonly config: MobileConfig,
  ) {}

  /** file.attach (C7): the upload request with the device's document id; the URL is not kept. */
  async attach(
    actor: ActorContext,
    principal: Principal,
    env: Envelope,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const p = parseOrRefuse(FileAttach, env.payload, 'The file details are not complete.');
    if (!FIELD_TYPES.includes(p.contentType))
      throw new ValidationError('This kind of file cannot be attached.', [
        { field: 'contentType', code: 'UNSUPPORTED_TYPE', message: TYPES_ACCEPTED },
      ]);
    // C7: the agency's limit (mobile.settings upload-max-bytes); a large file arrives in parts.
    const { uploadMaxBytes } = (await this.uow.run(actor, (tx) => this.config.settings(tx))).settings;
    if (p.sizeBytes > uploadMaxBytes)
      throw new ValidationError('The file is too large.', [
        {
          field: 'sizeBytes',
          code: 'TOO_LARGE',
          message: `Files can be up to ${megabytes(uploadMaxBytes)} MB.`,
        },
      ]);
    const documentId = env.recordId;
    if (!documentId)
      throw new ValidationError('A file needs its id.', [
        { field: 'recordId', code: 'REQUIRED', message: 'Send the file id.' },
      ]);
    const record: FieldRecord = { id: documentId, version: 0, documentId, sha256: p.sha256.toLowerCase() };
    const ticket = await this.documents.requestUpload(
      committing(actor, (tx) => commit(tx, record)),
      principal.permissions,
      {
        categoryKey: p.category,
        subjectType: p.subjectType,
        subjectId: p.subjectId,
        title: p.title,
        contentType: p.contentType as UploadRequest['contentType'],
        sizeBytes: p.sizeBytes,
        indexFields: p.indexFields,
      },
      documentId,
    );
    return { ...record, uploadUrl: ticket.uploadUrl, expiresInSeconds: ticket.expiresInSeconds };
  }

  /** file.complete: checked against the SHA-256 the device declared when it attached the file. */
  async complete(actor: ActorContext, env: Envelope, commit: FieldCommit): Promise<FieldRecord> {
    const { documentId } = parseOrRefuse(FileComplete, env.payload, 'Name the document to complete.');
    const declared = await this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select({ response: syncCommand.response })
        .from(syncCommand)
        .where(
          and(
            eq(syncCommand.userId, actor.userId),
            eq(syncCommand.type, 'file.attach'),
            eq(syncCommand.recordId, documentId),
          ),
        );
      return (row?.response as CommandResult | undefined)?.record?.['sha256'];
    });
    if (typeof declared !== 'string')
      throw new ValidationError('This file was not attached from this app.', [
        { field: 'documentId', code: 'NOT_ATTACHED', message: 'Attach the file first.' },
      ]);
    const record: FieldRecord = { id: documentId, version: 1, documentId, sha256: declared };
    const done = await this.documents.complete(
      committing(actor, (tx) => commit(tx, record)),
      documentId,
      declared,
    );
    return { ...record, scanStatus: done.scanStatus };
  }
}
