import { ForbiddenError } from '@ccwis/contracts';
import { ancillaryPayment, purchaseAuthorization } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertCanReadCase,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';

/** Opens a case's provider expenses and purchase authorizations from an approval item (Q47-2). */
export const FINANCE_CASE_READ = 'finance.case.read';

/** Approval items on a case open the finance view for users without casework access (Q47-2). */
export function financeCaseLink(recordId: string, granted: readonly string[]): string | undefined {
  if (granted.includes('casework.case.read') || !granted.includes(FINANCE_CASE_READ)) return undefined;
  return `/app/finance/cases/${recordId}`;
}

/**
 * The finance read path into a service case (increment 58, Q47-2). Finance staff have no casework
 * access, so they cannot open the case page. With `finance.case.read` they see the case number, its
 * members' names, and the case's finance records only, and only on a case that has a provider
 * expense or a purchase authorization. Each read is audited. Increment 135: `finance.case.read` is
 * limited to its data scope, and sealed and restricted cases follow the shared case read rule.
 */
@Injectable()
export class FinanceCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  summary(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, { oversight: [FINANCE_CASE_READ] });
      const [expense] = await tx.db
        .select({ id: ancillaryPayment.id })
        .from(ancillaryPayment)
        .where(eq(ancillaryPayment.caseId, caseId))
        .limit(1);
      const [purchase] = await tx.db
        .select({ id: purchaseAuthorization.id })
        .from(purchaseAuthorization)
        .where(eq(purchaseAuthorization.caseId, caseId))
        .limit(1);
      if (!expense && !purchase) throw new ForbiddenError('This case has no finance records to review.');
      const people = await this.persons.summaries(
        tx,
        ctx.members.map((m) => m.personId),
      );
      await tx.audit({
        action: 'finance.case-read',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { caseNumber: ctx.caseNumber },
      });
      return {
        id: ctx.id,
        caseNumber: ctx.caseNumber,
        status: ctx.status,
        members: ctx.members.map((m) => {
          const p = people.find((x) => x.id === m.personId);
          return {
            personId: m.personId,
            roles: m.roles,
            person: p ? { givenName: p.givenName, familyName: p.familyName } : null,
          };
        }),
        hasExpenses: Boolean(expense),
        hasPurchases: Boolean(purchase),
      };
    });
  }
}
