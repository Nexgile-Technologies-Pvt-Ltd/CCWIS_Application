import { InvalidTransitionError } from '@ccwis/contracts';
import { adoption } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { type AdoptionRow, currentPlacement } from './adoption-checks.js';
import type { AdoptionSubsidyFact, AdoptionSubsidyGate } from './adoption-subsidy-ports.js';
import { assertStopOpen, type StopsDeps } from './adoption-stops.js';
import { CourtLink } from './court-link.js';
import { RemovalListeners } from './removal-listeners.js';

const CLOSED = ['finalised', 'withdrawn'];

/**
 * Increment 282 (ADP3-23…3-33): the adoption planning page's step order for the adoption subsidy stop
 * finance owns (`casework.adoption-stop-order`: the stop waits for the approved adoption planning),
 * the adoptive family's provider the agreement starts from, and (Q10) the birth record an agreement
 * moved by break the link came from. Approvals (gating): second human review.
 */
@Injectable()
export class AdoptionSubsidyGateService implements AdoptionSubsidyGate {
  constructor(
    private readonly court: CourtLink,
    private readonly listeners: RemovalListeners,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {}

  private get deps(): StopsDeps {
    return { defs: this.defs, court: this.court, responses: this.responses, subsidies: this.listeners };
  }

  async adoption(tx: Tx, caseId: string, childPersonId: string): Promise<AdoptionSubsidyFact | null> {
    const row = await this.row(tx, caseId, childPersonId);
    return row ? this.fact(tx, row) : null;
  }

  async openStop(tx: Tx, caseId: string, childPersonId: string, stop: string): Promise<AdoptionSubsidyFact> {
    const row = await this.row(tx, caseId, childPersonId);
    if (!row || row.status === 'withdrawn')
      throw new InvalidTransitionError('Start the adoption planning for this child first.');
    if (row.breakStatus === 'approved')
      throw new InvalidTransitionError('The link is broken: the agreement is worked on the adoption case.');
    await assertStopOpen(tx, this.deps, row, stop);
    return this.fact(tx, row);
  }

  async birthRecordOf(tx: Tx, adoptionCaseId: string, newPersonId: string) {
    const [row] = await tx.db
      .select({ caseId: adoption.caseId, childPersonId: adoption.childPersonId })
      .from(adoption)
      .where(and(eq(adoption.adoptionCaseId, adoptionCaseId), eq(adoption.newPersonId, newPersonId)))
      .limit(1);
    return row ?? null;
  }

  /** The child's open adoption on the case, else the latest. */
  private async row(tx: Tx, caseId: string, childPersonId: string): Promise<AdoptionRow | null> {
    const rows = await tx.db
      .select()
      .from(adoption)
      .where(and(eq(adoption.caseId, caseId), eq(adoption.childPersonId, childPersonId)))
      .orderBy(desc(adoption.createdAt));
    return rows.find((r) => !CLOSED.includes(r.status)) ?? rows[0] ?? null;
  }

  private async fact(tx: Tx, row: AdoptionRow): Promise<AdoptionSubsidyFact> {
    const placed = row.adoptiveProviderId ? null : await currentPlacement(tx, row.caseId, row.childPersonId);
    return {
      adoptionId: row.id,
      caseId: row.caseId,
      childPersonId: row.childPersonId,
      status: row.status,
      providerRefId: row.adoptiveProviderId ?? placed?.providerRefId ?? null,
    };
  }
}
