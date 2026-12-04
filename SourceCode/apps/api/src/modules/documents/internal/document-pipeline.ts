import { createHash } from 'node:crypto';
import { ConcurrencyConflictError, ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { document, documentCategory, documentVersion } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { DOCUMENT_EVENTS, type DocumentFacts } from '../documents.api.js';
import { LegalHoldService } from './legal-holds.js';
import { OBJECT_STORE, type ObjectStore } from './object-store.js';
import { DOCUMENT_SCANNER, type DocumentScanner } from './scanner.js';

/**
 * The documents pipeline (increment 68; plan-next-tranche §1). After the browser has put the file in
 * the object store, the uploader completes the upload: the server reads the stored file, records its
 * SHA-256 and true size (a size other than the one declared is refused), and has it scanned. From
 * then on the version is fixed: it is never completed again, and e-signatures bind to its hash.
 * Downloads and signatures need a clean scan.
 *
 * Increment 161: each upload is a version (`document_version`). Completing a version makes it the
 * document's current one (the document row mirrors it); earlier versions stay as they were.
 */
@Injectable()
export class DocumentPipeline {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore,
    @Inject(DOCUMENT_SCANNER) private readonly scanner: DocumentScanner,
    private readonly holds: LegalHoldService,
  ) {}

  /**
   * The first upload (increment 68): completes version 1. The mobile app passes the SHA-256 it
   * computed when the file was captured (technical documentation §6.6): a different stored file is
   * refused before anything is recorded, and a completion sent again after a lost response returns
   * the completed version when its hash is that one, instead of "already complete".
   */
  complete(actor: ActorContext, id: string, expectedSha256?: string) {
    return this.completeVersion(actor, id, 1, expectedSha256);
  }

  completeVersion(actor: ActorContext, id: string, number: number, expectedSha256?: string) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const v = await this.version(tx, id, number);
      if (v.createdBy !== actor.userId)
        throw new ForbiddenError('Only the person who uploaded the document completes it.');
      if (v.completedAt && expectedSha256 && v.sha256 === expectedSha256.toLowerCase())
        return {
          id,
          versionNumber: number,
          sha256: v.sha256,
          sizeBytes: v.sizeBytes ?? 0,
          scanStatus: v.scanStatus,
        };
      if (v.completedAt) throw new ConcurrencyConflictError('This upload is already complete.');
      // A hold placed while the new version was being uploaded stops it (increment 161).
      if (number > 1) await this.holds.assertNotHeld(tx, row, 'add a version to');
      const hashed = await this.hash(v.objectKey);
      if (!hashed) throw new ValidationError('The file has not been uploaded yet.', []);
      if (v.sizeBytes !== null && hashed.size !== v.sizeBytes)
        throw new ValidationError(
          'The uploaded file is not the size that was declared. Upload it again.',
          [],
        );
      if (expectedSha256 && hashed.sha256 !== expectedSha256.toLowerCase())
        throw new ValidationError(
          'The uploaded file is not the one captured on the device. Upload it again.',
          [
            {
              field: 'sha256',
              code: 'HASH_MISMATCH',
              message: 'The uploaded file differs from the one captured.',
            },
          ],
        );
      const stream = await this.store.read(v.objectKey);
      const verdict = stream ? await this.scanner.scan(stream) : 'failed';
      const scan = {
        sha256: hashed.sha256,
        sizeBytes: hashed.size,
        completedAt: tx.now,
        scanStatus: verdict ?? ('pending' as const),
        scanEngine: this.scanner.engine,
        scannedAt: verdict ? tx.now : null,
      };
      const [done] = await tx.db
        .update(documentVersion)
        .set({ ...scan, version: v.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(documentVersion.id, v.id), eq(documentVersion.version, v.version)))
        .returning();
      if (!done) throw new ConcurrencyConflictError('Someone else changed this document. Reload it.');
      // The newest completed version is the document's current one.
      if (number >= row.currentVersion || !row.completedAt) {
        const [updated] = await tx.db
          .update(document)
          .set({
            ...scan,
            objectKey: v.objectKey,
            contentType: v.contentType,
            currentVersion: number,
            version: row.version + 1,
            updatedBy: actor.userId,
            updatedAt: tx.now,
          })
          .where(and(eq(document.id, id), eq(document.version, row.version)))
          .returning();
        if (!updated) throw new ConcurrencyConflictError('Someone else changed this document. Reload it.');
      }
      await tx.audit({
        action: number === 1 ? 'document.completed' : 'document.version-completed',
        entityType: 'documents.document',
        entityId: id,
        after: {
          versionNumber: number,
          sha256: hashed.sha256,
          sizeBytes: hashed.size,
          scanStatus: done.scanStatus,
          engine: this.scanner.engine,
        },
      });
      await tx.publish({
        name: DOCUMENT_EVENTS.scanned,
        aggregateId: id,
        payload: { scanStatus: done.scanStatus, versionNumber: number },
      });
      return {
        id,
        versionNumber: number,
        sha256: hashed.sha256,
        sizeBytes: hashed.size,
        scanStatus: done.scanStatus,
      };
    });
  }

  /** What other modules need to know about a document (e-signature binds to its hash). */
  async facts(tx: Tx, id: string): Promise<DocumentFacts> {
    const row = await this.load(tx, id);
    const [category] = await tx.db
      .select({ key: documentCategory.key })
      .from(documentCategory)
      .where(eq(documentCategory.id, row.categoryId));
    return {
      id: row.id,
      title: row.title,
      categoryKey: category?.key ?? '',
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      sha256: row.sha256,
      scanStatus: row.scanStatus,
      completed: row.completedAt !== null,
      currentVersion: row.currentVersion,
    };
  }

  /** Increment 154: the ids of a record's documents (not deleted), e.g. an assessment's attachment options. */
  async idsFor(tx: Tx, subjectType: string, subjectId: string): Promise<string[]> {
    const rows = await tx.db
      .select({ id: document.id })
      .from(document)
      .where(
        and(
          eq(document.subjectType, subjectType),
          eq(document.subjectId, subjectId),
          isNull(document.deletedAt),
        ),
      );
    return rows.map((r) => r.id);
  }

  /**
   * Reads the stored file again and compares its hash (signing checks the file was not swapped).
   * Increment 161: with `sha256`, the version with that hash (an envelope's), which must be clean.
   */
  async verify(tx: Tx, id: string, sha256?: string): Promise<boolean> {
    const row = await this.load(tx, id);
    if (sha256 === undefined) {
      if (!row.sha256) return false;
      return (await this.hash(row.objectKey))?.sha256 === row.sha256;
    }
    const [v] = await tx.db
      .select()
      .from(documentVersion)
      .where(and(eq(documentVersion.documentId, id), eq(documentVersion.sha256, sha256)))
      .orderBy(desc(documentVersion.number))
      .limit(1);
    if (!v || !v.completedAt || v.scanStatus !== 'clean') return false;
    return (await this.hash(v.objectKey))?.sha256 === sha256;
  }

  async versionOf(tx: Tx, id: string, sha256: string): Promise<number | null> {
    const [v] = await tx.db
      .select({ number: documentVersion.number })
      .from(documentVersion)
      .where(and(eq(documentVersion.documentId, id), eq(documentVersion.sha256, sha256)))
      .orderBy(desc(documentVersion.number))
      .limit(1);
    return v?.number ?? null;
  }

  private async hash(key: string): Promise<{ sha256: string; size: number } | null> {
    const stream = await this.store.read(key);
    if (!stream) return null;
    const digest = createHash('sha256');
    let size = 0;
    for await (const chunk of stream) {
      const bytes = chunk as Buffer;
      digest.update(bytes);
      size += bytes.length;
    }
    return { sha256: digest.digest('hex'), size };
  }

  private async version(tx: Tx, id: string, number: number) {
    const [v] = await tx.db
      .select()
      .from(documentVersion)
      .where(and(eq(documentVersion.documentId, id), eq(documentVersion.number, number)));
    if (!v) throw new NotFoundError('Document version not found');
    return v;
  }

  private async load(tx: Tx, id: string) {
    const [row] = await tx.db
      .select()
      .from(document)
      .where(and(eq(document.id, id), isNull(document.deletedAt)));
    if (!row) throw new NotFoundError('Document not found');
    return row;
  }
}
