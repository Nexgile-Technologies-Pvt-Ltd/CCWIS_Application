import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SubsidyPaymentHistory } from './subsidy-payment-history.js';

/** Increment 273 (ADP4-39): a case's guardianship and adoption subsidy payments, read only. */
@Controller('finance')
export class SubsidyPaymentController {
  constructor(private readonly history: SubsidyPaymentHistory) {}

  @Get('cases/:caseId/subsidy-payments')
  @RequirePermission('finance.agreement.read', 'read')
  forCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.history.forCase(a, caseId, capabilitiesOf(p.permissions));
  }
}
