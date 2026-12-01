import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ReceivableAccounts } from './receivable-accounts.js';
import { ReceivablePlans } from './receivable-plans.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const CollectionStatusBody = z.object({ collectionStatus: code });
const PlanBody = z.object({
  option: z.enum(['percentage', 'monthly-amount', 'number-of-months']),
  value: z.number().int().positive().max(100_000_000),
  startOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reasons: z.string().trim().max(2000).optional(),
});
const NoticeBody = z.object({ template: code });

/**
 * Increment 169 (S1 Fin016–Fin022, FD 14 images 2, 5, 9, 14, 16): receivables by provider, the
 * original payments a receivable can name, the collection status, payment plans, collection notices
 * and the fiscal audit trail.
 */
@Controller('finance/receivables')
export class ReceivableAccountsController {
  constructor(
    private readonly accounts: ReceivableAccounts,
    private readonly plans: ReceivablePlans,
  ) {}

  @Get('providers')
  @RequirePermission('finance.payment.read', 'read')
  providers(
    @Query('search') search: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.accounts.providerList(a, String(search ?? '').slice(0, 100), capabilitiesOf(p.permissions));
  }

  @Get('providers/:providerRefId')
  @RequirePermission('finance.payment.read', 'read')
  provider(
    @Param('providerRefId', ParseUUIDPipe) providerRefId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.accounts.provider(a, providerRefId, capabilitiesOf(p.permissions));
  }

  @Get('providers/:providerRefId/original-payments')
  @RequirePermission('finance.payment.use', 'use')
  originalPayments(
    @Param('providerRefId', ParseUUIDPipe) providerRefId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.accounts.originalPayments(a, providerRefId, capabilitiesOf(p.permissions));
  }

  @Post(':id/collection-status')
  @RequirePermission('finance.payment.use', 'use')
  collectionStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.accounts.setCollectionStatus(a, id, parseBody(CollectionStatusBody, b).collectionStatus);
  }

  @Post(':id/payment-plan')
  @RequirePermission('finance.payment.use', 'use')
  paymentPlan(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.plans.plan(a, id, parseBody(PlanBody, b));
  }

  @Get(':id/notices')
  @RequirePermission('finance.payment.read', 'read')
  notices(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.notices(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/notices')
  @RequirePermission('finance.payment.use', 'use')
  generated(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.plans.generated(a, id, parseBody(NoticeBody, b).template);
  }

  @Get(':id/audit-trail')
  @RequirePermission('finance.payment.read', 'read')
  auditTrail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.auditTrail(a, id, capabilitiesOf(p.permissions));
  }
}
