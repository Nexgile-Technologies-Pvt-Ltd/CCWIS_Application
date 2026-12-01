import { InvalidTransitionError } from '@ccwis/contracts';
import { document, legalHold } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { satisfies } from '../../authz/authz.api.js';
import {
  DOCUMENT_PERMISSIONS,
  DOCUMENT_SUBJECTS,
  type LegalHolds,
  type LegalHoldView,
  type Permissions,
} from '../documents.api.js';

export type HoldRow = typeof legalHold.$inferSelect;
type DocRow = Pick<typeof document.$inferSelect, 'id' | 'subjectType' | 'subjectId' | 'aboutPersonIds'>;

/** A hold as the panel shows it; the reason only for those who may place and release holds. */
export function holdView(row: HoldRow, permissions: Permissions): LegalHoldView {
  return {
    id: row.id,
    version: row.version,
    scope: row.scope as 'document' | 'subject',
    documentId: row.documentId,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    reason: satisfies(permissions?.get(DOCUMENT_PERMISSIONS.legalHold), 'use') ? row.reason : null,
    placedAt: row.createdAt.toISOString(),
    placedBy: row.createdBy,
  };
}

/**
 * Increment 161: which active legal holds cover a document. A document is held by a hold on itself,
 * on its record (scope subject: the case, report or person it is filed on) or, for a hold on a
 * person, by being about that person (its `persons` index fields). Read by the documents routes
 * (delete, new version, index change), by retention purge, and by investigation expungement.
 */
@Injectable()
export class LegalHoldService implements LegalHolds {
  /** Active holds per document id. */
  async holdsFor(tx: Tx, docs: readonly DocRow[]): Promise<Map<string, HoldRow[]>> {
    const out = new Map<string, HoldRow[]>(docs.map((d) => [d.id, []]));
    if (!docs.length) return out;
    const subjectIds = [...new Set(docs.flatMap((d) => [d.subjectId, ...(d.aboutPersonIds ?? [])]))];
    const rows = await tx.db
      .select()
      .from(legalHold)
      .where(
        and(
          isNull(legalHold.releasedAt),
          or(
            inArray(
              legalHold.documentId,
              docs.map((d) => d.id),
            ),
            inArray(legalHold.subjectId, subjectIds),
          ),
        ),
      );
    for (const d of docs) {
      const about = new Set(d.aboutPersonIds ?? []);
      out.set(
        d.id,
        rows.filter((h) =>
          h.scope === 'document'
            ? h.documentId === d.id
            : (h.subjectType === d.subjectType && h.subjectId === d.subjectId) ||
              (h.subjectType === DOCUMENT_SUBJECTS.person && about.has(h.subjectId ?? '')),
        ),
      );
    }
    return out;
  }

  /** Refuses a change to a held document: "…; it cannot be deleted" and so on. */
  async assertNotHeld(tx: Tx, doc: DocRow, verb: string): Promise<void> {
    const holds = (await this.holdsFor(tx, [doc])).get(doc.id) ?? [];
    if (holds.length)
      throw new InvalidTransitionError(`This document is on legal hold; you cannot ${verb} it.`);
  }

  async subjectHeld(tx: Tx, subjectType: string, subjectId: string): Promise<boolean> {
    return (await this.activeOnSubject(tx, subjectType, subjectId)).length > 0;
  }

  activeOnSubject(tx: Tx, subjectType: string, subjectId: string): Promise<HoldRow[]> {
    return tx.db
      .select()
      .from(legalHold)
      .where(
        and(
          isNull(legalHold.releasedAt),
          eq(legalHold.scope, 'subject'),
          eq(legalHold.subjectType, subjectType),
          eq(legalHold.subjectId, subjectId),
        ),
      );
  }
}
