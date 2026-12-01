import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { report } from '@ccwis/db';
import { inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  APPROVAL_UNITS,
  type ApprovalUnits,
  type ApprovalUnitsRegistry,
} from '../../workflow/workflow.api.js';

/** Increment 141: the screening decision's report unit, for the approval inbox's data scope. */
@Injectable()
export class ReportApprovalUnits implements ApprovalUnits, OnModuleInit {
  readonly recordTypes = ['intake.report'];

  constructor(@Inject(APPROVAL_UNITS) private readonly registry: ApprovalUnitsRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async unitsOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string | null>> {
    const rows = await tx.db
      .select({ id: report.id, unit: report.orgUnitId })
      .from(report)
      .where(inArray(report.id, [...ids]));
    return new Map(rows.map((r) => [r.id, r.unit]));
  }

  /** Increment 162: the report number (notification labels). */
  async labelsOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
    const rows = await tx.db
      .select({ id: report.id, label: report.reportNumber })
      .from(report)
      .where(inArray(report.id, [...ids]));
    return new Map(rows.map((r) => [r.id, r.label]));
  }
}
