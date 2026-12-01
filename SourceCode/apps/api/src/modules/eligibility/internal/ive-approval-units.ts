import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { assistanceDetermination, iveDetermination } from '@ccwis/db';
import { inArray } from 'drizzle-orm';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  APPROVAL_UNITS,
  type ApprovalUnits,
  type ApprovalUnitsRegistry,
} from '../../workflow/workflow.api.js';

/** Increment 141: a IV-E determination's unit (its case's), for the approval inbox's data scope. */
@Injectable()
export class IveApprovalUnits implements ApprovalUnits, OnModuleInit {
  // Increment 171: and the adoption and guardianship assistance determinations.
  readonly recordTypes = ['eligibility.ive-determination', 'eligibility.assistance-determination'];

  constructor(
    @Inject(APPROVAL_UNITS) private readonly registry: ApprovalUnitsRegistry,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async unitsOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string | null>> {
    const rows = await tx.db
      .select({ id: iveDetermination.id, caseId: iveDetermination.caseId })
      .from(iveDetermination)
      .where(inArray(iveDetermination.id, [...ids]));
    rows.push(
      ...(await tx.db
        .select({ id: assistanceDetermination.id, caseId: assistanceDetermination.caseId })
        .from(assistanceDetermination)
        .where(inArray(assistanceDetermination.id, [...ids]))),
    );
    const facts = await this.cases.readFacts(tx, [...new Set(rows.map((r) => r.caseId))]);
    return new Map(rows.map((r) => [r.id, facts.get(r.caseId)?.orgUnitId ?? null]));
  }
}
