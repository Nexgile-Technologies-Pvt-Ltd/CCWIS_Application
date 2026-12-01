import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { CheckStatuses } from './check-status.js';
import { MaintenancePayables } from './maintenance-payables.js';

const PaidQuery = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  providerId: z.string().trim().min(1).max(60).optional(),
  clientId: z.string().trim().min(1).max(60).optional(),
});
const PaymentNumber = z.string().regex(/^[A-Z]{2,4}-\d{2}-\d{3,}$/);
const CheckStatusBody = z.object({ checkStatus: z.string().regex(/^[a-z][a-z0-9-]*$/) });

/**
 * Accounts payable (increment 186; S1 Fin012 and Fin013, FD 14 images 6 and 15): the maintenance
 * payment search, the View Payment window and Update Check Status on any paid payment.
 */
@Controller('finance')
export class PayablesController {
  constructor(
    private readonly maintenance: MaintenancePayables,
    private readonly checks: CheckStatuses,
  ) {}

  @Get('maintenance-payments/paid')
  @RequirePermission('finance.payment.read', 'read')
  paid(
    @Query() q: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.maintenance.search(a, parseBody(PaidQuery, q), capabilitiesOf(p.permissions));
  }

  @Get('maintenance-payments/statements/:number')
  @RequirePermission('finance.payment.read', 'read')
  statement(@Param('number') n: string, @CurrentActor() a: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.maintenance.statement(a, parseBody(PaymentNumber, n), capabilitiesOf(p.permissions));
  }

  @Post('payments/:number/check-status')
  @RequirePermission('finance.payment.use', 'use')
  checkStatus(
    @Param('number') n: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.checks.update(
      a,
      parseBody(PaymentNumber, n),
      parseBody(CheckStatusBody, b).checkStatus,
      capabilitiesOf(p.permissions),
    );
  }
}
