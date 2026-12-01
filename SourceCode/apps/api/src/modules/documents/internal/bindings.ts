import { InvalidTransitionError } from '@ccwis/contracts';
import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DocumentBindingChecker, DocumentBindingRegistry } from '../documents.api.js';

/**
 * Increment 161: modules whose records bind a document (e-signature envelopes) register here; a
 * bound document is never deleted. A bound version is never changed in any case: versions are
 * only ever superseded by a new one.
 */
@Injectable()
export class DocumentBindings implements DocumentBindingRegistry {
  private readonly checkers: DocumentBindingChecker[] = [];

  register(checker: DocumentBindingChecker): void {
    this.checkers.push(checker);
  }

  async assertUnbound(tx: Tx, documentId: string): Promise<void> {
    for (const c of this.checkers) {
      const why = await c.bindingOf(tx, documentId);
      if (why) throw new InvalidTransitionError(`${why}; it cannot be deleted.`);
    }
  }
}
