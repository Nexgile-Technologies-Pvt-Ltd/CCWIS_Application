import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { PaPayments } from './pa-payments.js';
import { PurchasePayables } from './purchase-payables.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const InvoiceBody = z.object({
  vendorId: z.string().uuid().optional(),
  invoiceNumber: z.string().trim().min(1).max(60),
  invoiceOn: isoDate,
  serviceOn: isoDate,
  amountCents: z.number().int().positive().max(100_000_000),
  // Increment 168 (FD 14 image 8): Payment Method*, Store Receipt ID, 1099 Reportable and Type.
  paymentMethod: z.string().regex(/^[a-z][a-z0-9-]*$/),
  storeReceiptId: z.string().trim().max(60).optional(),
  reportable1099: z.boolean().optional(),
  type1099: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .optional(),
});

const SearchQuery = z.object({
  vendorId: z.string().trim().min(1).max(60).optional(),
  clientId: z.string().trim().min(1).max(60).optional(),
});

/** Vendor invoices paid against approved purchase authorizations (increment 46). */
@Controller('finance')
export class PaPaymentController {
  constructor(
    private readonly payments: PaPayments,
    private readonly payables: PurchasePayables,
  ) {}

  /** Increment 186 (S1 r98): search by Vendor ID and Client ID. */
  @Get('purchase-payments')
  @RequirePermission('finance.payment.read', 'read')
  overview(
    @Query() q: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.payables.overview(a, parseBody(SearchQuery, q), capabilitiesOf(p.permissions));
  }

  @Post('purchase-authorizations/:id/payments')
  @RequirePermission('finance.payment.use', 'use')
  enter(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.payments.enter(a, id, parseBody(InvoiceBody, b));
  }
}
