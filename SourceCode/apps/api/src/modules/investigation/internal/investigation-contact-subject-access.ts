import { NotFoundError } from '@ccwis/contracts';
import { contact } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  DOCUMENT_SUBJECTS,
  type Permissions,
  SUBJECT_ACCESS_REGISTRY,
  type SubjectAccessChecker,
  type SubjectAccessRegistry,
} from '../../documents/documents.api.js';
import { InvestigationSubjectAccess } from './investigation-subject-access.js';

/**
 * Increment 150 (CJAMS Documents grid and UPLOAD on a contact note): a CPS contact note's documents
 * follow its case's read rule (`InvestigationSubjectAccess`, increment 140).
 */
@Injectable()
export class InvestigationContactSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [DOCUMENT_SUBJECTS.investigationContact];

  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    private readonly cases: InvestigationSubjectAccess,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, contactId: string, permissions: Permissions): Promise<void> {
    const [row] = await tx.db
      .select({ caseId: contact.investigationId })
      .from(contact)
      .where(eq(contact.id, contactId));
    if (!row) throw new NotFoundError('Contact note not found');
    await this.cases.assertCanRead(tx, row.caseId, permissions);
  }
}
