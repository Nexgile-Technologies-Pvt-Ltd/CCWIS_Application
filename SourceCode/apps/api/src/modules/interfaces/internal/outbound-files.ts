import { outboundFile } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type {
  InboundHandler,
  InboundHandlerRegistry,
  OutboundFileInput,
  OutboundFiles,
} from '../interfaces.api.js';

/** Freezes a module's output for delivery (increment 166); the content is masked in the row audit. */
@Injectable()
export class OutboundFilesService implements OutboundFiles {
  async stage(tx: Tx, file: OutboundFileInput) {
    const sha256 = createHash('sha256').update(file.content, 'utf8').digest('hex');
    const values = {
      fileName: file.fileName,
      contentType: file.contentType,
      content: file.content,
      sha256,
      byteLength: Buffer.byteLength(file.content, 'utf8'),
      updatedBy: tx.actor.userId,
      updatedAt: tx.now,
    };
    const [existing] = await tx.db
      .select({ id: outboundFile.id, version: outboundFile.version })
      .from(outboundFile)
      .where(and(eq(outboundFile.kind, file.kind), eq(outboundFile.sourceId, file.sourceId)));
    if (existing) {
      await tx.db
        .update(outboundFile)
        .set({ ...values, version: existing.version + 1 })
        .where(eq(outboundFile.id, existing.id));
      return { fileId: existing.id, sha256 };
    }
    const [row] = await tx.db
      .insert(outboundFile)
      .values({
        ...values,
        agencyId: tx.actor.agencyId,
        kind: file.kind,
        sourceType: file.sourceType,
        sourceId: file.sourceId,
        createdBy: tx.actor.userId,
      })
      .returning({ id: outboundFile.id });
    if (!row) throw new Error('Insert returned nothing');
    return { fileId: row.id, sha256 };
  }
}

/** The inbound handlers the owning modules registered at start-up, by message type. */
@Injectable()
export class InboundHandlers implements InboundHandlerRegistry {
  private readonly handlers = new Map<string, InboundHandler>();

  register(handler: InboundHandler): void {
    if (this.handlers.has(handler.messageType))
      throw new Error(`An inbound handler for ${handler.messageType} is already registered`);
    this.handlers.set(handler.messageType, handler);
  }

  get(messageType: string): InboundHandler | undefined {
    return this.handlers.get(messageType);
  }
}
