import { NotFoundError } from '@ccwis/contracts';
import { guardianship } from '@ccwis/db';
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
import { GuardianshipApplication } from './guardianship-application.js';

/**
 * Increment 269 (GAP1-22, GAP1-23): the guardianship application's documents (the signed copy and
 * other attachments) follow its service case's read rule (`CaseSubjectAccess`), and a file is
 * accepted only after the application was sent for approval ("Please click on 'Submit for Approval'
 * before uploading a file").
 */
@Injectable()
export class GapApplicationSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [DOCUMENT_SUBJECTS.gapApplication];

  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    private readonly cases: CaseSubjectAccess,
    private readonly application: GuardianshipApplication,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, guardianshipId: string, permissions: Permissions): Promise<void> {
    const [row] = await tx.db
      .select({ caseId: guardianship.caseId })
      .from(guardianship)
      .where(eq(guardianship.id, guardianshipId));
    if (!row) throw new NotFoundError('Guardianship not found');
    await this.cases.assertCanRead(tx, row.caseId, permissions);
  }

  assertCanAttach(tx: Tx, guardianshipId: string): Promise<void> {
    return this.application.assertCanAttach(tx, guardianshipId);
  }
}
