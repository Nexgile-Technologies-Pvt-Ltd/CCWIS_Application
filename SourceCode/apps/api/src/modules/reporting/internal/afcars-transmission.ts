import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { afcarsRun } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  INBOUND_HANDLERS,
  type InboundHandlerRegistry,
  OUTBOUND_FILES,
  type OutboundFiles,
} from '../../interfaces/interfaces.api.js';
import { AFCARS_EVENTS, AFCARS_RUN_RECORD } from '../reporting.api.js';
import { AfcarsFileService } from './afcars-file.service.js';

/** The AFCARS file kind frozen for delivery (`interfaces.outbound_file.kind`). */
export const AFCARS_FILE_KIND = 'afcars-ooh';

/**
 * Increment 166 (45 CFR 1355.52(e)(1), 1355.43): the approved AFCARS file goes to the adapters.
 * At approval the file is built by the existing builder and frozen, and the approval is published
 * with the file's id, so an adapter sends exactly what the director approved. Without the agency's
 * AFCARS codes no file can be built: the approval still stands, the event says `fileId: null` and
 * the adapter dead-letters it with the reason. The transmission receipt comes back as an inbound
 * message (`afcars-receipt`) and is recorded on the run, audited.
 */
@Injectable()
export class AfcarsTransmission implements OnModuleInit {
  constructor(
    private readonly files: AfcarsFileService,
    @Inject(OUTBOUND_FILES) private readonly outbound: OutboundFiles,
    @Inject(INBOUND_HANDLERS) private readonly inbound: InboundHandlerRegistry,
  ) {}

  onModuleInit(): void {
    this.inbound.register({
      messageType: 'afcars-receipt',
      owner: 'reporting',
      handOff: (tx, value) => this.receipt(tx, value),
    });
  }

  async approved(tx: Tx, run: { id: string; periodStart: string; periodEnd: string }): Promise<void> {
    let fileId: string | null = null;
    try {
      const file = await this.files.build(tx, run.id);
      fileId = (
        await this.outbound.stage(tx, {
          kind: AFCARS_FILE_KIND,
          sourceType: AFCARS_RUN_RECORD,
          sourceId: run.id,
          fileName: file.fileName,
          contentType: 'application/xml',
          content: file.xml,
        })
      ).fileId;
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
    }
    await tx.publish({
      name: AFCARS_EVENTS.approved,
      aggregateId: run.id,
      payload: { runId: run.id, periodStart: run.periodStart, periodEnd: run.periodEnd, fileId },
    });
  }

  private async receipt(tx: Tx, value: Readonly<Record<string, string>>) {
    const runId = value['runId']!;
    const [run] = await tx.db.select().from(afcarsRun).where(eq(afcarsRun.id, runId));
    if (!run) throw new NotFoundError('There is no AFCARS run with this id.');
    if (run.status !== 'approved')
      throw new InvalidTransitionError(
        'Only an approved AFCARS file is transmitted; this run is not approved.',
      );
    const receipt = {
      outcome: value['outcome'],
      receivedOn: value['receivedOn'],
      reference: value['reference'],
      note: value['note'] ?? null,
    };
    await tx.audit({
      action: 'reporting.afcars-receipt-recorded',
      entityType: AFCARS_RUN_RECORD,
      entityId: runId,
      after: receipt,
    });
    await tx.publish({
      name: AFCARS_EVENTS.receiptRecorded,
      aggregateId: runId,
      payload: { runId, outcome: receipt.outcome },
    });
    return { reference: runId };
  }
}
