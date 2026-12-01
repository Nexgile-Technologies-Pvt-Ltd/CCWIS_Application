import {
  ancillaryAdjustment,
  ancillaryPayment,
  maintenanceAdjustment,
  payment,
  receivable,
  receivableTransaction,
} from '@ccwis/db';
import { type Actor, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
} from '../../workflow/workflow.api.js';
import { localDate } from './months.js';
import { PaymentLines } from './payment-lines.js';
import { loadReceivable, reduceBalance } from './receivables.js';

const WORKFLOW = 'finance.receivable';
const SETTINGS = 'finance.receivable-settings';

/**
 * Receivables and payment runs (increment 60, Q48-1; moved out of receivables.ts in increment 168):
 * a run raises a receivable for a provider whose recoveries exceed what it is paid, and offsets open
 * receivables from what it pays; the run's approval establishes and posts them, its cancellation
 * undoes them.
 */
@Injectable()
export class ReceivableRuns {
  constructor(
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    private readonly lines: PaymentLines,
  ) {}

  private async setting(tx: Tx, parameter: string): Promise<string> {
    const r = await this.defs.decide(tx, SETTINGS, { parameter });
    return String(r.outputs[0]?.['value'] ?? '');
  }

  /**
   * After a maintenance or ancillary run is built: what it pays each provider, net of the
   * recoveries it settles. A provider below zero gets a pending receivable for the shortfall and is
   * paid nothing; a provider above zero has its open receivables offset, oldest first, up to the
   * agency's percentage. Returns what to add to and take from the run's cash total.
   */
  async applyToRun(tx: Tx, runId: string): Promise<{ offsetCents: number; receivableCents: number }> {
    const net = new Map<string, number>();
    const add = (rows: { providerRefId: string; amountCents: number }[]) => {
      for (const r of rows) net.set(r.providerRefId, (net.get(r.providerRefId) ?? 0) + r.amountCents);
    };
    const cols = (
      t: typeof payment | typeof maintenanceAdjustment | typeof ancillaryPayment | typeof ancillaryAdjustment,
    ) => ({
      providerRefId: t.providerRefId,
      amountCents: t.amountCents,
    });
    add(await tx.db.select(cols(payment)).from(payment).where(eq(payment.runId, runId)));
    add(
      await tx.db
        .select(cols(maintenanceAdjustment))
        .from(maintenanceAdjustment)
        .where(eq(maintenanceAdjustment.runId, runId)),
    );
    add(
      await tx.db
        .select(cols(ancillaryPayment))
        .from(ancillaryPayment)
        .where(eq(ancillaryPayment.runId, runId)),
    );
    add(
      await tx.db
        .select(cols(ancillaryAdjustment))
        .from(ancillaryAdjustment)
        .where(eq(ancillaryAdjustment.runId, runId)),
    );

    const { version } = await this.defs.currentWorkflow(tx, WORKFLOW);
    const offsetOn = (await this.setting(tx, 'offset')) === 'yes';
    const percent = Math.min(100, Math.max(0, Number(await this.setting(tx, 'offset-percent')) || 0));
    const today = localDate(tx.now, await this.calendar.timeZone(tx));
    let receivableCents = 0;
    let offsetCents = 0;
    for (const [providerRefId, cents] of net) {
      if (cents < 0) {
        receivableCents += -cents;
        await tx.db.insert(receivable).values({
          agencyId: tx.actor.agencyId,
          providerRefId,
          source: 'run-shortfall',
          sourceRunId: runId,
          reason: 'unoffset-recovery',
          note: 'Recoveries settled by the payment run exceed what it pays the provider.',
          originalCents: -cents,
          balanceCents: -cents,
          // Increment 169 (S1 r145 Date Identified): the day the run found the shortfall.
          identifiedOn: today,
          status: 'pending',
          workflowVersion: version,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        });
        continue;
      }
      if (!offsetOn || cents === 0) continue;
      let room = Math.floor((cents * percent) / 100);
      let providerTaken = 0;
      const open = await tx.db
        .select()
        .from(receivable)
        .where(
          and(
            eq(receivable.providerRefId, providerRefId),
            eq(receivable.status, 'open'),
            gt(receivable.balanceCents, 0),
          ),
        )
        .orderBy(asc(receivable.createdAt));
      for (const r of open) {
        if (room <= 0) break;
        const take = Math.min(room, r.balanceCents);
        await tx.db.insert(receivableTransaction).values({
          agencyId: tx.actor.agencyId,
          receivableId: r.id,
          kind: 'offset',
          amountCents: take,
          receivedOn: today,
          method: 'offset',
          runId,
          status: 'pending',
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        });
        room -= take;
        providerTaken += take;
        offsetCents += take;
      }
      // Increment 186 (FD 14 image 6 Offset Amount): the offset on the provider's lines.
      if (providerTaken) await this.lines.allocateOffset(tx, runId, providerRefId, providerTaken);
    }
    return { offsetCents, receivableCents };
  }

  /** The run's approval establishes its receivables and posts its offsets; cancellation undoes both. */
  async settle(tx: Tx, runId: string, outcome: 'approved' | 'cancelled', actor: Actor | null = null) {
    const raised = await tx.db.select().from(receivable).where(eq(receivable.sourceRunId, runId));
    for (const r of raised.filter((x) => x.status === 'pending')) {
      if (outcome === 'approved' && actor)
        planTransition(
          await this.defs.workflowAt(tx, WORKFLOW, r.workflowVersion),
          r.status,
          'establish',
          actor,
        );
      await tx.db
        .update(receivable)
        .set({
          status: outcome === 'approved' ? 'open' : 'cancelled',
          receivableNumber: outcome === 'approved' ? await this.numbering.next(tx, 'receivable') : null,
          updatedBy: tx.actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(receivable.id, r.id));
    }
    const offsets = await tx.db
      .select()
      .from(receivableTransaction)
      .where(and(eq(receivableTransaction.runId, runId), eq(receivableTransaction.status, 'pending')));
    for (const o of offsets) {
      await tx.db
        .update(receivableTransaction)
        .set({
          status: outcome === 'approved' ? 'posted' : 'voided',
          updatedBy: tx.actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(receivableTransaction.id, o.id));
      if (outcome === 'approved')
        await reduceBalance(
          this.defs,
          tx,
          await loadReceivable(tx, o.receivableId),
          o.amountCents,
          actor ?? { userId: tx.actor.userId, roles: [] },
        );
    }
  }

  /** Receivables a run raised and the offsets it takes, for the run page. */
  async forRun(tx: Tx, runId: string) {
    const raised = await tx.db.select().from(receivable).where(eq(receivable.sourceRunId, runId));
    const offsets = await tx.db
      .select({ t: receivableTransaction, r: receivable })
      .from(receivableTransaction)
      .innerJoin(receivable, eq(receivable.id, receivableTransaction.receivableId))
      .where(eq(receivableTransaction.runId, runId));
    const name = async (id: string) => (await this.providers.get(tx, id)).name;
    type Line = { id: string; caseId: string | null } & Record<string, unknown>;
    const out = { raised: [] as Line[], offsets: [] as Line[] };
    for (const r of raised)
      out.raised.push({
        id: r.id,
        caseId: r.caseId,
        receivableNumber: r.receivableNumber,
        providerName: await name(r.providerRefId),
        amountCents: r.originalCents,
        status: r.status,
      });
    for (const { t, r } of offsets)
      out.offsets.push({
        id: t.id,
        caseId: r.caseId,
        receivableNumber: r.receivableNumber,
        providerName: await name(r.providerRefId),
        amountCents: t.amountCents,
        status: t.status,
      });
    return out;
  }
}
