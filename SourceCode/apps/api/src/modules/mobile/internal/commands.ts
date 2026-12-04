import { DomainError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { syncCommand } from '@ccwis/db';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { committing, type FieldCommit, type FieldRecord } from '../../../common/field-work.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RECORD_VIEWS, type RecordViews } from '../../audit/audit.api.js';
import { capabilitiesOf } from '../../authz/authz.api.js';
import {
  ALLOWED_CONTENT_TYPES,
  FIELD_DOCUMENTS,
  FIELD_MEDIA_TYPES,
  type FieldDocuments,
  MAX_UPLOAD_BYTES,
  type UploadRequest,
} from '../../documents/documents.api.js';
import { ESIGN_FIELD, type FieldSignatures } from '../../esign/esign.api.js';
import type { Principal } from '../../platform/platform.api.js';
import { Briefcase } from './briefcase.js';
import { ExceptionQueue } from './exception-queue.js';
import {
  AuditEvent,
  type CommandResult,
  type CommandResultKind,
  Envelope,
  errorBody,
  FileAttach,
  FileComplete,
  NOT_YET,
  parseOrRefuse,
  payloadHash,
} from './command-envelope.js';
import { BodyDiagrams } from './body-diagrams.js';
import { assertPermitted } from './command-permissions.js';
import { WorkerSafety } from './safety.js';

/** C7: what the app may attach (the web's types, and the video and audio it records). */
const FIELD_TYPES: readonly string[] = [...ALLOWED_CONTENT_TYPES, ...FIELD_MEDIA_TYPES];
const TYPES_ACCEPTED = 'Attach a PDF, JPEG, PNG or DOCX file, an MP4 or MOV video, or M4A audio.';

/**
 * POST /mobile/commands (technical documentation §6.2–§6.5, §12.1; API contract §8). Each command
 * commits on its own: the owning module's service runs it with its own rules, and the ledger row
 * (mobile.sync_command) is written in that same transaction. A command sent again with the same
 * content gets the first answer; one that lost access to its case goes to the exception queue.
 */
@Injectable()
export class CommandRunner {
  private readonly logger = new Logger('MobileCommands');

  constructor(
    private readonly uow: UnitOfWork,
    private readonly briefcase: Briefcase,
    @Inject(FIELD_DOCUMENTS) private readonly documents: FieldDocuments,
    @Inject(RECORD_VIEWS) private readonly views: RecordViews,
    @Inject(ESIGN_FIELD) private readonly signatures: FieldSignatures,
    private readonly exceptions: ExceptionQueue,
    private readonly safety: WorkerSafety,
    private readonly bodyDiagrams: BodyDiagrams,
  ) {}

  async run(actor: ActorContext, principal: Principal, deviceId: string, commands: readonly unknown[]) {
    const results: CommandResult[] = [];
    for (const raw of commands) results.push(await this.one(actor, principal, deviceId, raw));
    return { results };
  }

  private async one(
    actor: ActorContext,
    principal: Principal,
    deviceId: string,
    raw: unknown,
  ): Promise<CommandResult> {
    const parsed = Envelope.safeParse(raw);
    const rawId = (raw as { commandId?: unknown } | null)?.commandId;
    if (!parsed.success)
      return {
        commandId: typeof rawId === 'string' ? rawId : '',
        result: 'rejected',
        error: errorBody(
          new ValidationError(
            'The command envelope is not valid.',
            parsed.error.issues.map((i) => ({
              field: i.path.join('.'),
              code: 'INVALID',
              message: i.message,
            })),
          ),
          actor.correlationId,
        ),
      };
    const env = parsed.data;
    const hash = payloadHash(env);
    const seen = await this.ledgered(actor, [env.commandId, ...(env.dependsOn ?? [])]);
    const first = seen.get(env.commandId);
    if (first) {
      if (first.payloadHash === hash)
        return { ...(first.response as CommandResult), commandId: env.commandId, result: 'duplicate' };
      return {
        commandId: env.commandId,
        result: 'rejected',
        error: {
          code: 'IDEMPOTENCY_MISMATCH',
          message: 'This command id was already used for different content.',
          details: [],
          correlationId: actor.correlationId,
        },
      };
    }
    if ((env.dependsOn ?? []).some((dep) => !seen.has(dep)))
      return { commandId: env.commandId, result: 'dependency-pending' };
    if (!this.handles(env.type))
      return {
        commandId: env.commandId,
        result: 'rejected',
        error: {
          code: 'UNSUPPORTED_COMMAND',
          message: NOT_YET.has(env.type)
            ? `CCWIS does not accept ${env.type} from the mobile app yet.`
            : `${env.type} is not a mobile command.`,
          details: [],
          correlationId: actor.correlationId,
        },
      };
    const caps = capabilitiesOf(principal.permissions);
    try {
      assertPermitted(env, caps);
    } catch (e) {
      return this.failed(actor, env.commandId, e);
    }
    if (env.caseRef) {
      const refusal = await this.briefcase.refusal(actor, caps, env.caseRef.kind, env.caseRef.id);
      if (refusal === 'deleted')
        return {
          commandId: env.commandId,
          result: 'not-found',
          error: {
            code: 'NOT_FOUND',
            message: 'Case not found.',
            details: [],
            correlationId: actor.correlationId,
          },
        };
      if (refusal) {
        await this.exceptions.queue(actor, deviceId, env, refusal);
        return {
          commandId: env.commandId,
          result: 'forbidden',
          reason: 'access-lost',
          error: {
            code: 'FORBIDDEN',
            message: 'You no longer have access to this case.',
            details: [],
            correlationId: actor.correlationId,
          },
        };
      }
    }
    const capturedAt = env.capturedAt ? new Date(env.capturedAt) : null;
    const device: ActorContext = { ...actor, device: { deviceId, commandId: env.commandId, capturedAt } };
    const commit: FieldCommit = (tx, record) => this.writeLedger(tx, deviceId, env, hash, capturedAt, record);
    try {
      const record = await this.dispatch(device, principal, caps, env, commit);
      return { commandId: env.commandId, result: 'applied', record };
    } catch (e) {
      // The same command arriving twice at once: the second ledger insert fails; answer as a duplicate.
      const again = (await this.ledgered(actor, [env.commandId])).get(env.commandId);
      if (again?.payloadHash === hash)
        return { ...(again.response as CommandResult), commandId: env.commandId, result: 'duplicate' };
      const failed = this.failed(actor, env.commandId, e);
      // C17: the agency's rules may ask an administrator to review the conflict.
      if (failed.result === 'conflict') await this.exceptions.conflicted(actor, deviceId, env);
      return failed;
    }
  }

  private handles(type: string): boolean {
    return [
      'contact.record',
      'contact.update',
      'contact.revise',
      'assessment.save',
      'assessment.submit',
      'esign.sign',
      'body-diagram.save',
      'safety.check-in',
      'safety.check-out',
      'location.track',
      'file.attach',
      'file.complete',
      'file.annotate',
      'record.viewed',
      'ui.event',
    ].includes(type);
  }

  private async dispatch(
    actor: ActorContext,
    principal: Principal,
    caps: readonly string[],
    env: Envelope,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    switch (env.type) {
      case 'contact.record':
      case 'contact.update':
      case 'contact.revise': {
        const { caseRef, recordId } = target(env, 'contact');
        const source = this.briefcase.source(caseRef.kind);
        if (env.type === 'contact.record')
          return source.recordContact(actor, caseRef.id, env.payload, caps, recordId, commit);
        if (env.type === 'contact.revise')
          return source.reviseContact(actor, caseRef.id, recordId, env.payload, caps, commit);
        if (env.baseVersion === null || env.baseVersion === undefined)
          throw new ValidationError('A change to a saved note needs the version it was based on.', [
            { field: 'baseVersion', code: 'REQUIRED', message: 'Send the version you changed.' },
          ]);
        return source.updateContact(actor, caseRef.id, recordId, env.payload, env.baseVersion, caps, commit);
      }
      // C16: the case type's assessment service; recordId is the assessment's id.
      case 'assessment.save':
      case 'assessment.submit': {
        const { caseRef, recordId } = target(env, 'assessment');
        const source = this.briefcase.source(caseRef.kind);
        if (env.type === 'assessment.submit')
          return source.submitAssessment(actor, caseRef.id, recordId, env.payload, caps, commit);
        const base = env.baseVersion ?? null;
        return source.saveAssessment(actor, caseRef.id, recordId, env.payload, base, caps, commit);
      }
      // MOB-SIG-01: an in-person signature; recordId is the signer (the signature row).
      case 'esign.sign': {
        const { caseRef, recordId } = target(env, 'signature');
        if (caseRef.kind !== 'service') throw new NotFoundError('Envelope not found');
        return this.signatures.sign(actor, caseRef.id, recordId, env.payload, caps, commit);
      }
      // C8: a child body diagram on a contact note; recordId is the diagram's id.
      case 'body-diagram.save':
        return this.bodyDiagrams.save(actor, caps, env, commit);
      // C14: safety commands carry no case reference; they never wait for a case queue or its access.
      case 'safety.check-in':
        return this.safety.checkIn(actor, actor.device!.deviceId, env, commit);
      case 'safety.check-out':
        return this.safety.checkOut(actor, env, commit);
      case 'location.track':
        return this.safety.track(actor, actor.device!.deviceId, env, commit);
      case 'file.attach':
        return this.attach(actor, principal, env, commit);
      case 'file.complete':
        return this.complete(actor, env, commit);
      // C20: marks beside a completed photo; recordId is the annotation's id.
      case 'file.annotate': {
        const { recordId } = target(env, 'annotation');
        return this.documents.annotate(actor, principal, recordId, env.payload, commit);
      }
      case 'record.viewed':
      case 'ui.event':
        return this.auditEvent(actor, env, commit);
      default:
        throw new ValidationError(`${env.type} is not a mobile command.`, []);
    }
  }

  /** file.attach (C7): the upload request with the device's document id; the URL is not kept. */
  private async attach(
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
    if (p.sizeBytes > MAX_UPLOAD_BYTES)
      throw new ValidationError('The file is too large.', [
        { field: 'sizeBytes', code: 'TOO_LARGE', message: 'Files can be up to 25 MB.' },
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
  private async complete(actor: ActorContext, env: Envelope, commit: FieldCommit): Promise<FieldRecord> {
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

  /**
   * record.viewed and ui.event (C11): an offline record view goes into the audit trail as the
   * online view does (`<entity>.viewed`, following audit.settings), with the device's time.
   */
  private auditEvent(actor: ActorContext, env: Envelope, commit: FieldCommit): Promise<FieldRecord> {
    const p = parseOrRefuse(AuditEvent, env.payload, 'An audit event needs entityType, entityId and event.');
    const at = p.at ? new Date(p.at) : (actor.device?.capturedAt ?? null);
    const viewer: ActorContext = {
      ...actor,
      device: actor.device ? { ...actor.device, capturedAt: at } : undefined,
    };
    return this.uow.run(viewer, async (tx) => {
      if (env.type === 'record.viewed') await this.views.viewed(tx, p.entityType, p.entityId);
      else await tx.audit({ action: `mobile.ui.${p.event}`, entityType: p.entityType, entityId: p.entityId });
      const record: FieldRecord = { id: p.entityId, version: 0 };
      await commit(tx, record);
      return record;
    });
  }

  private async writeLedger(
    tx: Tx,
    deviceId: string,
    env: Envelope,
    hash: string,
    capturedAt: Date | null,
    record: FieldRecord,
  ): Promise<void> {
    const response: CommandResult = { commandId: env.commandId, result: 'applied', record };
    await tx.db.insert(syncCommand).values({
      agencyId: tx.actor.agencyId,
      userId: tx.actor.userId,
      commandId: env.commandId,
      deviceId,
      type: env.type,
      payloadHash: hash,
      result: 'applied',
      response,
      recordId: typeof record.id === 'string' ? record.id : (env.recordId ?? null),
      capturedAt,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
  }

  private ledgered(actor: ActorContext, ids: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select({
          commandId: syncCommand.commandId,
          payloadHash: syncCommand.payloadHash,
          response: syncCommand.response,
        })
        .from(syncCommand)
        .where(and(eq(syncCommand.userId, actor.userId), inArray(syncCommand.commandId, [...new Set(ids)])));
      return new Map(rows.map((r) => [r.commandId, r]));
    });
  }

  private failed(actor: ActorContext, commandId: string, e: unknown): CommandResult {
    if (e instanceof DomainError) {
      const result: CommandResultKind =
        e.category === 'conflict'
          ? 'conflict'
          : e.category === 'forbidden' || e.category === 'unauthenticated'
            ? 'forbidden'
            : e.category === 'not-found'
              ? 'not-found'
              : e.category === 'internal'
                ? 'retry'
                : 'rejected';
      return { commandId, result, error: errorBody(e, actor.correlationId) };
    }
    this.logger.error(
      JSON.stringify({
        correlationId: actor.correlationId,
        commandId,
        error: e instanceof Error ? e.message : String(e),
      }),
    );
    return {
      commandId,
      result: 'retry',
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong. Quote the reference to support.',
        details: [],
        correlationId: actor.correlationId,
      },
    };
  }
}

/** The case and record a case command names; both are required. */
function target(env: Envelope, noun: string) {
  if (!env.caseRef)
    throw new ValidationError(`A ${noun} needs a case.`, [
      { field: 'caseRef', code: 'REQUIRED', message: 'Name the case.' },
    ]);
  if (!env.recordId)
    throw new ValidationError(`A ${noun} needs its id.`, [
      { field: 'recordId', code: 'REQUIRED', message: `Send the ${noun} id.` },
    ]);
  return { caseRef: env.caseRef, recordId: env.recordId };
}
