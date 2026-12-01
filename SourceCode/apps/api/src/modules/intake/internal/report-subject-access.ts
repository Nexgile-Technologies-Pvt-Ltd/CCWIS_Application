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
import { assertCanSeeReport } from './report-restricted.js';
import { loadReport } from './report.store.js';

/**
 * Increment 140: a report's documents follow the report read rule: `intake.report.read`, and a
 * restricted report only for the worker who took it, the deciding supervisor, report deciders and
 * holders of `case.restricted.read` (`canSeeReport`). Registered with the documents module.
 */
@Injectable()
export class ReportSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [DOCUMENT_SUBJECTS.report];

  constructor(@Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, reportId: string, permissions: Permissions): Promise<void> {
    if (!satisfies(permissions?.get('intake.report.read'), 'read'))
      throw new ForbiddenError('You do not have access to intake reports.');
    assertCanSeeReport(await loadReport(tx, reportId), tx.actor, capabilitiesOf(permissions));
  }
}
