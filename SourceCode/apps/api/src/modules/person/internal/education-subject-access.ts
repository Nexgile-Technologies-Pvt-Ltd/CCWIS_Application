import { NotFoundError } from '@ccwis/contracts';
import { educationRecord } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  type Permissions,
  SUBJECT_ACCESS_REGISTRY,
  type SubjectAccessChecker,
  type SubjectAccessRegistry,
} from '../../documents/documents.api.js';
import { PersonSubjectAccess } from './person-subject-access.js';

/**
 * Increment 155 (CJAMS Education "Documents": 1st–4th Quarter Report Card, video 1 f0097): one
 * documents subject type per quarter, filed against the education record. They follow the person's
 * read rule (`PersonSubjectAccess`, increment 140).
 */
export const REPORT_CARD_SUBJECTS = [
  'person.education-q1',
  'person.education-q2',
  'person.education-q3',
  'person.education-q4',
] as const;

@Injectable()
export class EducationSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [...REPORT_CARD_SUBJECTS];

  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    private readonly persons: PersonSubjectAccess,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, recordId: string, permissions: Permissions): Promise<void> {
    const [row] = await tx.db
      .select({ personId: educationRecord.personId })
      .from(educationRecord)
      .where(and(eq(educationRecord.id, recordId), isNull(educationRecord.deletedAt)));
    if (!row) throw new NotFoundError('Education record not found');
    await this.persons.assertCanRead(tx, row.personId, permissions);
  }
}
