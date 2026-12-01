import { ForbiddenError } from '@ccwis/contracts';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, satisfies } from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import {
  type Permissions,
  SUBJECT_ACCESS_REGISTRY,
  type SubjectAccessChecker,
  type SubjectAccessRegistry,
} from '../../documents/documents.api.js';
import { IVE_RECORD } from '../eligibility.api.js';
import { iveReadRefusal } from './ive-access.js';
import { IveService } from './ive.service.js';

/**
 * Increment 188 (IVE-FC-10 Attachment): a IV-E foster care determination's documents follow the
 * determination's read rule (increment 139: sealed, the assigned specialist, restricted, the IV-E
 * supervisor within the data scope). Registered with the documents module at start-up.
 */
@Injectable()
export class IveSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [IVE_RECORD];

  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    private readonly ive: IveService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, id: string, permissions: Permissions): Promise<void> {
    if (!satisfies(permissions?.get('eligibility.ive.read'), 'read'))
      throw new ForbiddenError('You do not have access to IV-E determinations.');
    const row = await this.ive.load(tx, id);
    const ctx = (await this.cases.readFacts(tx, [row.caseId])).get(row.caseId);
    const refusal = ctx ? iveReadRefusal(ctx, row, tx.actor, capabilitiesOf(permissions)) : null;
    if (refusal) throw new ForbiddenError(refusal);
  }
}
