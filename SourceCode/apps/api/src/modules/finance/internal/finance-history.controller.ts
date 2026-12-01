import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { BoardRates } from './board-rates.js';
import { PaymentHistories } from './payment-histories.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const HistoryQuery = z
  .object({
    paymentType: z.enum(['maintenance', 'subsidy', 'ancillary', 'flex-fund', 'adjustment']).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'From must not be after To', path: ['to'] });

/**
 * Increment 187 (FD 14 images 2, 12, 18 and 23): the foster care rates, the client payment history
 * and funding source allocation history, and the provider payment history. Finance read only.
 */
@Controller('finance')
export class FinanceHistoryController {
  constructor(
    private readonly rates: BoardRates,
    private readonly histories: PaymentHistories,
  ) {}

  @Get('rates')
  @RequirePermission('finance.payment.read', 'read')
  boardRates(@CurrentActor() a: ActorContext) {
    return this.rates.list(a);
  }

  @Get('clients/:personId/payments')
  @RequirePermission('finance.payment.read', 'read')
  client(
    @Param('personId', ParseUUIDPipe) personId: string,
    @Query() q: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.histories.client(a, personId, parseBody(HistoryQuery, q), capabilitiesOf(p.permissions));
  }

  @Get('clients/:personId/funding-allocations')
  @RequirePermission('finance.payment.read', 'read')
  allocations(
    @Param('personId', ParseUUIDPipe) personId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.histories.allocations(a, personId, capabilitiesOf(p.permissions));
  }

  @Get('providers/:providerRefId/payments')
  @RequirePermission('finance.payment.read', 'read')
  provider(
    @Param('providerRefId', ParseUUIDPipe) providerRefId: string,
    @Query() q: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.histories.provider(
      a,
      providerRefId,
      parseBody(HistoryQuery, q),
      capabilitiesOf(p.permissions),
    );
  }
}
