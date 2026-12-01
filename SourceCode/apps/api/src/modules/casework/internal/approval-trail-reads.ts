import { DomainError, NotFoundError } from '@ccwis/contracts';
import { placement, removalEpisode } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ApprovalSubmission, SubjectPermissions } from '../../workflow/workflow.api.js';
import { CaseSubjectAccess } from './case-subject-access.js';
import { LivingArrangementSubjectAccess } from './living-arrangement-subject-access.js';

type Subject = Pick<ApprovalSubmission, 'subjectType' | 'subjectId'>;

/**
 * A refusal or "not found" (any typed DomainError) from a read rule becomes false, so the trail is
 * refused the same way whether or not the record exists; an unexpected failure still fails.
 */
async function allowed(check: () => Promise<void>): Promise<boolean> {
  try {
    await check();
    return true;
  } catch (err) {
    if (err instanceof DomainError) return false;
    throw err;
  }
}

/**
 * Increment 231 (OOH-D-32): who may read the approval trail of a placement or a living arrangement.
 * Both follow their service case's read rule (`CaseSubjectAccess`, increment 140: the case read
 * permission, sealed, the family worker and supervisor, restricted, oversight within the data scope,
 * an open QA grant), as the case page does. The approval handlers pass these as `canReadSubject`.
 */
@Injectable()
export class ApprovalTrailReads {
  constructor(
    private readonly cases: CaseSubjectAccess,
    private readonly arrangements: LivingArrangementSubjectAccess,
  ) {}

  placement(tx: Tx, subject: Subject, permissions: SubjectPermissions): Promise<boolean> {
    return allowed(async () => {
      const [row] = await tx.db
        .select({ caseId: placement.caseId })
        .from(placement)
        .where(eq(placement.id, subject.subjectId));
      if (!row) throw new NotFoundError('Placement not found');
      await this.cases.assertCanRead(tx, row.caseId, permissions);
    });
  }

  /** Increment 242 (B4): a removal's trail (the supervisor's Removal History) follows its case. */
  removal(tx: Tx, subject: Subject, permissions: SubjectPermissions): Promise<boolean> {
    return allowed(async () => {
      const [row] = await tx.db
        .select({ caseId: removalEpisode.caseId })
        .from(removalEpisode)
        .where(eq(removalEpisode.id, subject.subjectId));
      if (!row) throw new NotFoundError('Removal not found');
      await this.cases.assertCanRead(tx, row.caseId, permissions);
    });
  }

  livingArrangement(tx: Tx, subject: Subject, permissions: SubjectPermissions): Promise<boolean> {
    return allowed(() => this.arrangements.assertCanRead(tx, subject.subjectId, permissions));
  }
}
