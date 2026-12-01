import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { ancillaryPayment, paPayment, payment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';

const SETTINGS = 'finance.payables-settings';
/** Audit entity type of a check status change: the payment number is the entity. */
export const PAYMENT_RECORD = 'finance.payment';

/**
 * Increment 186 (S1 Fin012 r93-94, Fin013 r102-103: Update Check Status): the finance worker records
 * what happened to a paid payment's check (code table `check-status`: Cancelled, Remailed, Returned).
 * The statuses in `finance.payables-settings` `check-status-reserved` (Interfaced) are set only by
 * the accounting interface (D-8). A maintenance payment number covers all of the provider's lines in
 * the run, so they change together. Only paid payments in the user's scope are changed.
 */
@Injectable()
export class CheckStatuses {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  update(actor: ActorContext, paymentNumber: string, checkStatus: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'checkStatus', table: 'check-status', value: checkStatus },
      ]);
      const reserved = String(
        (await this.defs.decide(tx, SETTINGS, { parameter: 'check-status-reserved' })).outputs[0]?.[
          'value'
        ] ?? '',
      )
        .split(',')
        .map((s) => s.trim());
      if (reserved.includes(checkStatus)) {
        const message = 'This check status is set by the accounting interface, not by hand.';
        throw new ValidationError(message, [{ field: 'checkStatus', code: 'RESERVED', message }]);
      }
      const target = await this.find(tx, paymentNumber);
      await this.assertInScope(tx, caps, target.caseIds);
      if (target.statuses.some((s) => s !== target.paid))
        throw new InvalidTransitionError('Only a paid payment has a check status.');
      const set = { checkStatus, updatedBy: actor.userId, updatedAt: tx.now };
      if (target.kind === 'maintenance')
        await tx.db.update(payment).set(set).where(eq(payment.paymentNumber, paymentNumber));
      else if (target.kind === 'vendor')
        await tx.db.update(paPayment).set(set).where(eq(paPayment.paymentNumber, paymentNumber));
      else
        await tx.db
          .update(ancillaryPayment)
          .set(set)
          .where(eq(ancillaryPayment.paymentNumber, paymentNumber));
      await tx.audit({
        action: 'finance.check-status-updated',
        entityType: PAYMENT_RECORD,
        entityId: target.ids[0]!,
        before: { checkStatus: target.checkStatus },
        after: { paymentNumber, kind: target.kind, checkStatus },
      });
      return { paymentNumber, kind: target.kind, checkStatus };
    });
  }

  private async find(tx: Tx, paymentNumber: string) {
    const board = await tx.db.select().from(payment).where(eq(payment.paymentNumber, paymentNumber));
    if (board.length)
      return {
        kind: 'maintenance' as const,
        paid: 'approved',
        ids: board.map((r) => r.id),
        caseIds: board.map((r) => r.caseId),
        statuses: board.map((r) => r.status),
        checkStatus: board[0]!.checkStatus,
      };
    for (const [kind, table] of [
      ['vendor', paPayment],
      ['ancillary', ancillaryPayment],
    ] as const) {
      const rows = await tx.db
        .select({ id: table.id, caseId: table.caseId, status: table.status, checkStatus: table.checkStatus })
        .from(table)
        .where(eq(table.paymentNumber, paymentNumber));
      if (rows.length)
        return {
          kind,
          paid: 'paid',
          ids: rows.map((r) => r.id),
          caseIds: rows.map((r) => r.caseId),
          statuses: rows.map((r) => r.status),
          checkStatus: rows[0]!.checkStatus,
        };
    }
    throw new NotFoundError('Payment not found');
  }

  /** Increment 139: every case the payment pays for is in the user's finance.payment.read scope. */
  private async assertInScope(tx: Tx, caps: readonly string[], caseIds: readonly string[]) {
    const shown = await listableCases(this.cases, tx, caps, ['finance.payment.read'], caseIds);
    if (caseIds.some((id) => !shown.has(id))) throw new ForbiddenError('This payment is outside your area.');
  }
}
