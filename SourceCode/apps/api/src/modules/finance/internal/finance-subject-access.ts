import { ForbiddenError, NotFoundError } from '@ccwis/contracts';
import { paPayment, purchaseAuthorization } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, satisfies } from '../../authz/authz.api.js';
import {
  assertCanReadCase,
  listableCases,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import {
  DOCUMENT_SUBJECTS,
  type Permissions,
  SUBJECT_ACCESS_REGISTRY,
  type SubjectAccessRegistry,
} from '../../documents/documents.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { PA_OVERSIGHT } from './purchase-levels.js';

/** Who reads finance documents: the payment read permission (finance worker and fiscal supervisor). */
const READ = 'finance.payment.read';

function assertFinanceReader(permissions: Permissions): void {
  if (!satisfies(permissions?.get(READ), 'read'))
    throw new ForbiddenError('You do not have access to finance records.');
}

/**
 * Increment 186 (FIN-PA-14, FD 14 image 8 documents grid) and 187 (FIN-AR-32, FD 14 image 2 Documents
 * tab): the documents of a purchase payment and of a provider's accounts receivable follow the
 * finance read rule. A purchase payment's documents also need its case in the reader's
 * `finance.payment.read` scope, not sealed or restricted (increment 139).
 */
@Injectable()
export class FinanceSubjectAccess implements OnModuleInit {
  constructor(
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      subjectTypes: [DOCUMENT_SUBJECTS.purchasePayment],
      assertCanRead: (tx, id, permissions) => this.purchasePayment(tx, id, permissions),
    });
    this.registry.register({
      subjectTypes: [DOCUMENT_SUBJECTS.providerAccount],
      assertCanRead: (tx, id, permissions) => this.providerAccount(tx, id, permissions),
    });
    // Increment 238 (part B13 Add files): a purchase authorization's invoices follow its own read rule.
    this.registry.register({
      subjectTypes: [DOCUMENT_SUBJECTS.purchaseAuthorization],
      assertCanRead: (tx, id, permissions) => this.purchaseAuthorization(tx, id, permissions),
    });
  }

  /** Who reads the purchase authorization on its case (the family worker, approvers, finance). */
  private async purchaseAuthorization(tx: Tx, id: string, permissions: Permissions): Promise<void> {
    if (!satisfies(permissions?.get('finance.pa.read'), 'read'))
      throw new ForbiddenError('You do not have access to purchase authorizations.');
    const [row] = await tx.db
      .select({ caseId: purchaseAuthorization.caseId })
      .from(purchaseAuthorization)
      .where(eq(purchaseAuthorization.id, id));
    if (!row) throw new NotFoundError('Purchase authorization not found');
    const caps = capabilitiesOf(permissions);
    const ctx = await this.cases.context(tx, row.caseId);
    assertCanReadCase(ctx, tx.actor, caps, {
      oversight: PA_OVERSIGHT,
      granted: await this.cases.hasReadGrant(tx, row.caseId, caps),
    });
  }

  private async purchasePayment(tx: Tx, id: string, permissions: Permissions): Promise<void> {
    assertFinanceReader(permissions);
    const [row] = await tx.db
      .select({ caseId: paPayment.caseId })
      .from(paPayment)
      .where(eq(paPayment.id, id));
    if (!row) throw new NotFoundError('Payment not found');
    const shown = await listableCases(this.cases, tx, capabilitiesOf(permissions), [READ], [row.caseId]);
    if (!shown.has(row.caseId)) throw new ForbiddenError('This payment is outside your area.');
  }

  /** A provider account: the provider exists (the provider directory refuses an unknown id). */
  private async providerAccount(tx: Tx, id: string, permissions: Permissions): Promise<void> {
    assertFinanceReader(permissions);
    await this.providers.get(tx, id);
  }
}
