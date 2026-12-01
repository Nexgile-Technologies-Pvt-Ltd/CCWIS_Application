import { assistanceDetermination } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { SubsidyIveOpener } from '../eligibility.api.js';
import { IveAssistanceService } from './ive-assistance.service.js';

/**
 * Increment 274 (Q8 (a)): the approved guardianship agreement opens the child's initial IV-E
 * guardianship assistance determination, or finds the one already open (sent by the case worker
 * before), and gives its id to the agreement (`subsidy_agreement.ive_determination_id`).
 * Eligibility: second human review required.
 */
@Injectable()
export class IveSubsidyOpener implements SubsidyIveOpener {
  constructor(private readonly service: IveAssistanceService) {}

  async openGuardianship(tx: Tx, input: { caseId: string; childPersonId: string }): Promise<string> {
    const opened = await this.service.insert(tx, {
      caseId: input.caseId,
      childPersonId: input.childPersonId,
      program: 'guardianship',
      kind: 'initial',
    });
    if (opened) return opened.id;
    const [existing] = await tx.db
      .select({ id: assistanceDetermination.id })
      .from(assistanceDetermination)
      .where(
        and(
          eq(assistanceDetermination.caseId, input.caseId),
          eq(assistanceDetermination.childPersonId, input.childPersonId),
          eq(assistanceDetermination.program, 'guardianship'),
          eq(assistanceDetermination.kind, 'initial'),
          eq(assistanceDetermination.periodNo, 0),
        ),
      );
    if (!existing) throw new Error('The IV-E guardianship determination could not be opened.');
    return existing.id;
  }

  /** Increment 282: the child's initial IV-E adoption assistance determination, if opened (not opened here). */
  async adoptionDetermination(tx: Tx, input: { caseId: string; childPersonId: string }) {
    const [row] = await tx.db
      .select({ id: assistanceDetermination.id })
      .from(assistanceDetermination)
      .where(
        and(
          eq(assistanceDetermination.caseId, input.caseId),
          eq(assistanceDetermination.childPersonId, input.childPersonId),
          eq(assistanceDetermination.program, 'adoption'),
          eq(assistanceDetermination.kind, 'initial'),
          eq(assistanceDetermination.periodNo, 0),
        ),
      );
    return row?.id ?? null;
  }
}
