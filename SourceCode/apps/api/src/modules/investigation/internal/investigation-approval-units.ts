import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { investigation } from '@ccwis/db';
import { inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  APPROVAL_UNITS,
  type ApprovalUnits,
  type ApprovalUnitsRegistry,
} from '../../workflow/workflow.api.js';

/** Increment 141: a CPS case's unit (assessments, completion, case requests), for the approval inbox's data scope. */
@Injectable()
export class InvestigationApprovalUnits implements ApprovalUnits, OnModuleInit {
  readonly recordTypes = ['investigation'];

  constructor(@Inject(APPROVAL_UNITS) private readonly registry: ApprovalUnitsRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async unitsOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string | null>> {
    const rows = await tx.db
      .select({ id: investigation.id, unit: investigation.orgUnitId })
      .from(investigation)
      .where(inArray(investigation.id, [...ids]));
    return new Map(rows.map((r) => [r.id, r.unit]));
  }

  /** Increment 162: the case number (notification labels). */
  async labelsOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
    const rows = await tx.db
      .select({ id: investigation.id, label: investigation.caseNumber })
      .from(investigation)
      .where(inArray(investigation.id, [...ids]));
    return new Map(rows.map((r) => [r.id, r.label]));
  }
}
