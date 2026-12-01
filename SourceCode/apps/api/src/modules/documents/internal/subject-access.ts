import { ForbiddenError, NotFoundError } from '@ccwis/contracts';
import { document, documentCategory } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { documentCategoryPermission, satisfies } from '../../authz/authz.api.js';
import type {
  Permissions,
  SubjectAccess,
  SubjectAccessChecker,
  SubjectAccessRegistry,
} from '../documents.api.js';

/** Category access is checked on every access, in addition to the route permission (§6.6, PR12). */
export function canUseCategory(
  permissions: Permissions,
  categoryKey: string,
  level: 'read' | 'use',
): boolean {
  return satisfies(permissions?.get(documentCategoryPermission(categoryKey)), level);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Increment 140: the registry of subject access checkers. Intake, investigation, casework and person
 * register theirs at start-up; the documents controller and global search ask it. A subject type
 * nobody registered is refused: a document is never readable just because its record is unknown.
 */
@Injectable()
export class SubjectAccessService implements SubjectAccessRegistry, SubjectAccess {
  private readonly checkers = new Map<string, SubjectAccessChecker>();

  register(checker: SubjectAccessChecker): void {
    for (const type of checker.subjectTypes) {
      if (this.checkers.has(type)) throw new Error(`Subject access for "${type}" is registered twice`);
      this.checkers.set(type, checker);
    }
  }

  handles(subjectType: string): boolean {
    return this.checkers.has(subjectType);
  }

  async assertCanRead(tx: Tx, subjectType: string, subjectId: string, permissions: Permissions) {
    const checker = this.checkers.get(subjectType);
    if (!checker) throw new ForbiddenError('Documents are not available for this kind of record.');
    if (!UUID.test(subjectId)) throw new NotFoundError('Record not found');
    await checker.assertCanRead(tx, subjectId, permissions);
  }

  /** Increment 269: the record's own rule for adding a file now (none: always). */
  async assertCanAttach(tx: Tx, subjectType: string, subjectId: string): Promise<void> {
    await this.checkers.get(subjectType)?.assertCanAttach?.(tx, subjectId);
  }

  async canRead(tx: Tx, subjectType: string, subjectId: string, permissions: Permissions) {
    try {
      await this.assertCanRead(tx, subjectType, subjectId, permissions);
      return true;
    } catch (err) {
      if (err instanceof ForbiddenError || err instanceof NotFoundError) return false;
      throw err;
    }
  }

  async canReadDocument(tx: Tx, documentId: string, permissions: Permissions): Promise<boolean> {
    if (!UUID.test(documentId)) return false;
    const [found] = await tx.db
      .select({
        subjectType: document.subjectType,
        subjectId: document.subjectId,
        categoryKey: documentCategory.key,
      })
      .from(document)
      .innerJoin(documentCategory, eq(documentCategory.id, document.categoryId))
      .where(and(eq(document.id, documentId), isNull(document.deletedAt)));
    if (!found || !canUseCategory(permissions, found.categoryKey, 'read')) return false;
    return this.canRead(tx, found.subjectType, found.subjectId, permissions);
  }
}
