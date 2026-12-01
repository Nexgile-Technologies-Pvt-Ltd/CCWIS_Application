import { subsidyAgreement } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { FinanceAfcarsSource } from '../finance.api.js';

/**
 * Approved (or since ended) guardianship and adoption subsidy agreements, for AFCARS (h)(14)
 * (increment 38; read from the subsidy model since increment 272, ADR-014). The
 * agreement type says whether it is title IV-E or state/tribal.
 */
@Injectable()
export class FinanceAfcars implements FinanceAfcarsSource {
  async agreements(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    return tx.db
      .select({
        childPersonId: subsidyAgreement.childPersonId,
        program: subsidyAgreement.program,
        agreementType: subsidyAgreement.agreementType,
        status: subsidyAgreement.status,
      })
      .from(subsidyAgreement)
      .where(
        and(
          inArray(subsidyAgreement.childPersonId, [...childPersonIds]),
          inArray(subsidyAgreement.status, ['approved', 'ended']),
        ),
      );
  }
}
