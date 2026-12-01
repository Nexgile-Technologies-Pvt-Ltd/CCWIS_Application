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
import { assertCanReadCase, CASE_SEALED_READ } from '../casework.api.js';
import { CaseFacts } from './case-facts.js';
import { hasOpenGrant, loadCase } from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';

/**
 * Increment 140: a service case's documents follow the case read rule (`assertCanReadCase`: sealed,
 * the family worker and supervisor, restricted, oversight within the data scope, an open QA grant),
 * as the case page does, including the worker of a still-open investigation of the same report
 * (Q8-6). Registered with the documents module at start-up.
 */
@Injectable()
export class CaseSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [DOCUMENT_SUBJECTS.serviceCase];

  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    private readonly facts: CaseFacts,
    private readonly investigations: InvestigationLink,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, caseId: string, permissions: Permissions): Promise<void> {
    if (!satisfies(permissions?.get('casework.case.read'), 'read'))
      throw new ForbiddenError('You do not have access to service cases.');
    const caps = capabilitiesOf(permissions);
    const row = await loadCase(tx, caseId);
    const ctx = await this.facts.context(tx, caseId);
    if (ctx.sealed && !caps.includes(CASE_SEALED_READ)) throw new ForbiddenError('This case is sealed.');
    const investigators = row.reportId
      ? await this.investigations.openInvestigationWorkers(tx, row.reportId)
      : [];
    if (investigators.includes(tx.actor.userId)) return;
    const granted = await hasOpenGrant(tx, caseId, caps);
    assertCanReadCase(ctx, tx.actor, caps, { granted });
  }
}
