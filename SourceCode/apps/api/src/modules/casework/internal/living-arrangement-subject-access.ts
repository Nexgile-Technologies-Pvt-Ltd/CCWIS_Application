import { NotFoundError } from '@ccwis/contracts';
import { livingArrangement } from '@ccwis/db';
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
import { CaseSubjectAccess } from './case-subject-access.js';

/**
 * Increment 184 (CJAMS hospitalization Documents and UPLOAD, FD 15 img20; OOH-51): a living
 * arrangement's documents follow its service case's read rule (`CaseSubjectAccess`, increment 140).
 */
@Injectable()
export class LivingArrangementSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [DOCUMENT_SUBJECTS.livingArrangement];

  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    private readonly cases: CaseSubjectAccess,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, arrangementId: string, permissions: Permissions): Promise<void> {
    const [row] = await tx.db
      .select({ caseId: livingArrangement.caseId })
      .from(livingArrangement)
      .where(eq(livingArrangement.id, arrangementId));
    if (!row) throw new NotFoundError('Living arrangement not found');
    await this.cases.assertCanRead(tx, row.caseId, permissions);
  }
}
