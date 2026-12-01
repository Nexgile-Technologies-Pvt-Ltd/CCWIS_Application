import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { jurisdictionTransfer, transferReview } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICWA_RECORD } from '../icwa.api.js';
import { IcwaAccess } from './icwa-access.js';
import { audit, blank, courtSetting, notAfter, plusDays, saveRow } from './icwa-court-common.js';
import { fieldError } from './icwa.store.js';

type ReviewRow = typeof transferReview.$inferSelect;
type TransferRow = typeof jurisdictionTransfer.$inferSelect;
const TIMER = 'icwa-transfer-review-due';

/**
 * Transfer pending (increment 179; ICWA-20; Minn. R. Juv. Prot. P. 31.01 subd. 7; 25 CFR 23.117): once
 * the district court orders a transfer to tribal court it keeps jurisdiction until the tribal court
 * exercises it, and reviews the case every `transfer-review-days` (90) days. Ordering opens the first
 * review; holding one opens the next; recording the outcome of the transfer closes the open review.
 */
@Injectable()
export class IcwaTransferReviews {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  list(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(transferReview)
      .where(eq(transferReview.childPersonId, childId))
      .orderBy(asc(transferReview.dueOn));
  }

  /** The court ordered the transfer; the tribal court has not yet exercised jurisdiction. */
  order(actor: ActorContext, transferId: string, orderedOn: string) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select()
        .from(jurisdictionTransfer)
        .where(eq(jurisdictionTransfer.id, transferId));
      if (!row) throw new NotFoundError('Transfer request not found');
      if (row.status !== 'requested')
        throw new InvalidTransitionError('This transfer request is not waiting for the court.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      if (!row.findingsOn || row.goodCauseToDeny !== false)
        throw new InvalidTransitionError('Record the court’s findings with no good cause to deny first.');
      notAfter('orderedOn', orderedOn, await this.calendar.today(tx), 'order date');
      if (orderedOn < row.findingsOn)
        throw fieldError('orderedOn', 'BEFORE_FINDINGS', 'The order cannot be before the findings.');
      const saved = await saveRow<TransferRow>(
        tx,
        jurisdictionTransfer,
        row,
        { status: 'pending', orderedOn },
        'transfer request',
      );
      const review = await this.next(tx, saved, orderedOn);
      await audit(tx, row.childPersonId, 'icwa.transfer-ordered', {
        transferId,
        orderedOn,
        reviewDue: review.dueOn,
      });
      return saved;
    });
  }

  hold(
    actor: ActorContext,
    id: string,
    input: { heldOn: string; hearingId?: string | undefined; note?: string | undefined },
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(transferReview).where(eq(transferReview.id, id));
      if (!row) throw new NotFoundError('Review not found');
      assertVersion(row.version, expected, 'review');
      if (row.status !== 'due') throw new InvalidTransitionError('This review is already recorded.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      notAfter('heldOn', input.heldOn, await this.calendar.today(tx), 'review date');
      const [transfer] = await tx.db
        .select()
        .from(jurisdictionTransfer)
        .where(eq(jurisdictionTransfer.id, row.transferId));
      if (input.heldOn < (transfer?.orderedOn ?? ''))
        throw fieldError('heldOn', 'BEFORE_ORDER', 'The review cannot be before the transfer order.');
      const saved = await saveRow<ReviewRow>(
        tx,
        transferReview,
        row,
        { status: 'held', heldOn: input.heldOn, hearingId: input.hearingId ?? null, note: blank(input.note) },
        'review',
      );
      await this.timers.satisfy(tx, id, TIMER);
      const next = await this.next(tx, transfer!, input.heldOn);
      await audit(tx, row.childPersonId, 'icwa.transfer-review-held', {
        reviewId: id,
        heldOn: input.heldOn,
        nextDue: next.dueOn,
      });
      return saved;
    });
  }

  /** The transfer's outcome is recorded: the open review is no longer needed. */
  async close(tx: Tx, transferId: string): Promise<void> {
    const open = await tx.db
      .select()
      .from(transferReview)
      .where(and(eq(transferReview.transferId, transferId), eq(transferReview.status, 'due')));
    for (const r of open) {
      await saveRow<ReviewRow>(tx, transferReview, r, { status: 'closed' }, 'review');
      await this.timers.satisfy(tx, r.id, TIMER);
    }
  }

  private async next(tx: Tx, transfer: TransferRow, from: string): Promise<ReviewRow> {
    const days = Number(await courtSetting(tx, this.defs, 'transfer-review-days')) || 90;
    const dueOn = plusDays(from, days);
    const [row] = await tx.db
      .insert(transferReview)
      .values({
        agencyId: tx.actor.agencyId,
        childPersonId: transfer.childPersonId,
        caseId: transfer.caseId,
        transferId: transfer.id,
        dueOn,
        status: 'due',
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    const ctx = await this.cases.context(tx, transfer.caseId);
    const owner = ctx.familyWorkerId ?? ctx.supervisorId;
    if (owner)
      await this.timers.start(tx, {
        recordType: ICWA_RECORD,
        recordId: row!.id,
        key: TIMER,
        label: `Review while the transfer to tribal court is pending · ${ctx.caseNumber}`,
        dueAt: new Date(`${dueOn}T12:00:00Z`),
        ownerUserId: owner,
        ruleRef: 'icwa.court-timeframes#transfer-review-days (Rule 31.01 subd. 7)',
      });
    return row!;
  }
}
