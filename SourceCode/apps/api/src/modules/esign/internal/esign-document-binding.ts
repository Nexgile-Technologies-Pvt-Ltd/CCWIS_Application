import { signatureEnvelope } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  DOCUMENT_BINDINGS,
  type DocumentBindingChecker,
  type DocumentBindingRegistry,
} from '../../documents/documents.api.js';

/**
 * Increment 161: a document an envelope was made for (not voided) is never deleted. Its signed
 * version never changes either: a new version supersedes it, and the envelope keeps its hash.
 */
@Injectable()
export class EsignDocumentBinding implements DocumentBindingChecker, OnModuleInit {
  constructor(@Inject(DOCUMENT_BINDINGS) private readonly registry: DocumentBindingRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async bindingOf(tx: Tx, documentId: string): Promise<string | null> {
    const [env] = await tx.db
      .select({ id: signatureEnvelope.id })
      .from(signatureEnvelope)
      .where(and(eq(signatureEnvelope.documentId, documentId), ne(signatureEnvelope.status, 'voided')))
      .limit(1);
    return env ? 'This document is part of an e-signature envelope' : null;
  }
}
