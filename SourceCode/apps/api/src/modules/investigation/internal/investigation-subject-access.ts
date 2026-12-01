import { ForbiddenError } from '@ccwis/contracts';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, satisfies } from '../../authz/authz.api.js';
import {
  DOCUMENT_SUBJECTS,
  type Permissions,
  SUBJECT_ACCESS_REGISTRY,
  type SubjectAccessChecker,
  type SubjectAccessRegistry,
} from '../../documents/documents.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { assertCanSee, canSeeRestricted, loadInvestigation } from './investigation.store.js';

/**
 * Increment 140: an investigation's documents follow the case page's read rule:
 * `investigation.case.read`, `assertCanSee` (assigned, oversight within the data scope, appeal
 * retention review) and, for a case from a restricted report, `canSeeRestricted`.
 */
@Injectable()
export class InvestigationSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [DOCUMENT_SUBJECTS.investigation];

  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, id: string, permissions: Permissions): Promise<void> {
    if (!satisfies(permissions?.get('investigation.case.read'), 'read'))
      throw new ForbiddenError('You do not have access to investigations.');
    const caps = capabilitiesOf(permissions);
    const row = await loadInvestigation(tx, id);
    assertCanSee(row, tx.actor, caps);
    if ((await this.intake.restricted(tx, [row.reportId])).size && !canSeeRestricted(row, tx.actor, caps))
      throw new ForbiddenError('This case is restricted.');
  }
}
