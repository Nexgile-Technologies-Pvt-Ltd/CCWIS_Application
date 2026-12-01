import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { FinanceApprovers } from './finance-approvers.js';
import { ReceiptReversals } from './receipt-reversals.js';
import { ReceivableCollections } from './receivable-collections.js';
import { Receivables } from './receivables.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const cents = z.number().int().positive().max(100_000_000);
const approverId = z.string().uuid().optional();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ReceivableBody = z.object({
  providerRefId: z.string().uuid(),
  reason: code,
  // Increment 187 (FD 14 image 14, S1 r132; FIN-AR-12): Reason* in words, required; Notes optional.
  note: z.string().trim().min(1).max(2000),
  notes: z.string().trim().max(2000).optional(),
  amountCents: cents,
  approverId,
  // Increment 169 (FD 14 image 14): the original payment, Collection Status* and Date Identified.
  originalPaymentType: code.optional(),
  originalPaymentId: z.string().uuid().optional(),
  collectionStatus: code,
  identifiedOn: isoDate.optional(),
});
const ReceiptBody = z.object({
  amountCents: cents,
  receivedOn: isoDate,
  method: code,
  reference: z.string().trim().max(100).optional(),
  // Increment 169 (S1 r163-165): Payment Type* and Notes.
  paymentType: code,
  note: z.string().trim().max(2000).optional(),
});

const WriteOffBody = z.object({
  amountCents: cents,
  reason: code,
  note: z.string().trim().min(10).max(2000),
  approverId,
});
/** Increment 168 (S1 Fin021): a partial or full amount, a coded reason, notes, and the supervisor. */
const ReverseBody = z.object({
  amountCents: cents,
  reason: code,
  note: z.string().trim().max(2000).optional(),
  approverId,
});

/**
 * Accounts receivable, receipts (increment 60, Q48-1), write-offs and receipt reversals (increment
 * 73; increment 168: reversals need a finance supervisor's approval, and requests name the supervisor).
 */
@Controller('finance')
export class ReceivableController {
  constructor(
    private readonly receivables: Receivables,
    private readonly collections: ReceivableCollections,
    private readonly reversals: ReceiptReversals,
    private readonly approvers: FinanceApprovers,
  ) {}

  /** Increment 168: the finance supervisors a request can be sent to (CJAMS "Route ... Approval"). */
  @Get('approvers')
  @RequirePermission('finance.payment.use', 'use')
  approverChoices(@CurrentActor() a: ActorContext) {
    return this.approvers.choices(a);
  }

  @Get('receivables')
  @RequirePermission('finance.payment.read', 'read')
  list(@CurrentActor() a: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.receivables.list(a, capabilitiesOf(p.permissions));
  }

  @Post('receivables')
  @RequirePermission('finance.payment.use', 'use')
  create(@Body() b: unknown, @CurrentActor() a: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.receivables.create(a, parseBody(ReceivableBody, b), capabilitiesOf(p.permissions));
  }

  @Post('receivables/:id/receipts')
  @RequirePermission('finance.payment.use', 'use')
  receipt(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.receivables.receipt(a, id, parseBody(ReceiptBody, b), capabilitiesOf(p.permissions));
  }

  @Post('receivables/:id/write-offs')
  @RequirePermission('finance.payment.use', 'use')
  writeOff(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.collections.writeOff(a, id, parseBody(WriteOffBody, b), capabilitiesOf(p.permissions));
  }

  @Post('receivables/:id/receipts/:receiptId/reverse')
  @RequirePermission('finance.payment.use', 'use')
  reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.reversals.request(a, id, receiptId, parseBody(ReverseBody, b));
  }
}
