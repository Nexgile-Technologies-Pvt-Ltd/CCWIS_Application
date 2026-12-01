import { ForbiddenError, NotFoundError } from '@ccwis/contracts';
import { document, documentCategory } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { Principal } from '../../platform/platform.api.js';
import type { DocumentView } from '../documents.api.js';
import { canUseCategory, SubjectAccessService } from './subject-access.js';

export type DocumentRow = typeof document.$inferSelect;

/** Category access is checked on every access, in addition to the route permission (§6.6, PR12). */
export function assertCategory(principal: Principal, categoryKey: string, level: 'read' | 'use'): void {
  if (!canUseCategory(principal.permissions, categoryKey, level)) {
    throw new ForbiddenError('You do not have access to this document category.');
  }
}

export function toView(row: DocumentRow, categoryKey: string): DocumentView & { createdAt: string } {
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    categoryKey,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    contentType: row.contentType,
    scanStatus: row.scanStatus,
    sha256: row.sha256,
    currentVersion: row.currentVersion,
    indexFields: row.indexFields,
    createdAt: row.createdAt.toISOString(),
    links: { self: `/api/v1/documents/${row.id}`, download: `/api/v1/documents/${row.id}/download` },
  };
}

/**
 * One document for a route (increment 161): it exists and is not deleted, its category allows the
 * level asked, and the user may read its record (increment 140). Every document route uses it.
 */
@Injectable()
export class DocumentAccess {
  constructor(private readonly subjects: SubjectAccessService) {}

  async load(
    tx: Tx,
    id: string,
    principal: Principal,
    level: 'read' | 'use',
  ): Promise<{ doc: DocumentRow; categoryKey: string }> {
    const [found] = await tx.db
      .select({ doc: document, categoryKey: documentCategory.key })
      .from(document)
      .innerJoin(documentCategory, eq(documentCategory.id, document.categoryId))
      .where(and(eq(document.id, id), isNull(document.deletedAt)));
    if (!found) throw new NotFoundError('Document not found');
    assertCategory(principal, found.categoryKey, level);
    await this.subjects.assertCanRead(tx, found.doc.subjectType, found.doc.subjectId, principal.permissions);
    return found;
  }
}
