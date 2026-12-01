import { assistanceDetermination } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  type AcaStatusFact,
  type AcaStatusSource,
  REMOVAL_LISTENER_BINDING,
  type RemovalListenerBinding,
} from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { ASSISTANCE_WORKFLOW } from '../eligibility.api.js';

/**
 * Increment 281 (ADP2-30, ADP3-12): the status of a child's adoption applicable child assessment
 * (kind `aca`), for the adoption planning stop: current status, the applicability decision and who
 * approved it. Registered with casework (dependency inversion: eligibility depends on casework).
 */
@Injectable()
export class IveAcaStatus implements AcaStatusSource, OnModuleInit {
  constructor(
    @Inject(REMOVAL_LISTENER_BINDING) private readonly binding: RemovalListenerBinding,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  onModuleInit(): void {
    this.binding.addAcaStatusSource?.(this);
  }

  async acaStatus(tx: Tx, caseId: string, childPersonId: string): Promise<AcaStatusFact | null> {
    const [row] = await tx.db
      .select()
      .from(assistanceDetermination)
      .where(
        and(
          eq(assistanceDetermination.caseId, caseId),
          eq(assistanceDetermination.childPersonId, childPersonId),
          eq(assistanceDetermination.program, 'adoption'),
          eq(assistanceDetermination.kind, 'aca'),
        ),
      );
    if (!row) return null;
    const definition = await this.defs.workflowAt(tx, ASSISTANCE_WORKFLOW, row.workflowVersion);
    const approved = row.status === 'approved';
    return {
      id: row.id,
      status: row.status,
      statusLabel: definition.states.find((s) => s.key === row.status)?.label ?? row.status,
      decision: row.outcome,
      decisionLabel: row.outcome ? await this.codes.labelOf(tx, 'ive-aca-status', row.outcome) : null,
      approvedBy: approved ? row.decidedBy : null,
      approvedAt: approved ? row.updatedAt.toISOString() : null,
    };
  }
}
