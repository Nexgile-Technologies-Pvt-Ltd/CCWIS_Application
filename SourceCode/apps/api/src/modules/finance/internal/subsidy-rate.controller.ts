import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SubsidyRatePeriods } from './subsidy-rate-periods.js';
import { SubsidyRateView } from './subsidy-rate-view.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/);
const RateBody = z.object({
  providerRefId: z.string().uuid().nullable().optional(),
  rateType: code.nullable().optional(),
  transactionOn: isoDate.nullable().optional(),
  beginOn: isoDate,
  endOn: isoDate,
  monthlyCents: z.number().int().positive().max(100_000_000),
  negotiatedOn: isoDate.nullable().optional(),
  stateOfficeApproved: z.boolean().nullable().optional(),
  stateOfficeApprovedOn: isoDate.nullable().optional(),
  specialNeeds: z.boolean().nullable().optional(),
  specialNeedsBasis: code.nullable().optional(),
  relationship: z.string().max(200).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});
const EndEarlyBody = z.object({ endOn: isoDate, notes: z.string().max(4000).nullable().optional() });
const ForCaseQuery = z.object({
  childPersonId: z.string().uuid(),
  program: z.enum(['guardianship', 'adoption']),
});

/**
 * Increment 275 (GAP3-10…3-21, ADP3-35…3-42): the rate periods of guardianship and adoption
 * subsidy agreements. The supervisor decides through the approval inbox (or the rate step, which
 * uses the same decision endpoint).
 */
@Controller('finance')
export class SubsidyRateController {
  constructor(
    private readonly rates: SubsidyRatePeriods,
    private readonly view: SubsidyRateView,
  ) {}

  @Get('cases/:caseId/subsidy-rates')
  @RequirePermission('finance.agreement.read', 'read')
  forCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Query() q: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { childPersonId, program } = parseBody(ForCaseQuery, q);
    return this.view.forCase(a, caseId, childPersonId, program, capabilitiesOf(p.permissions));
  }

  @Get('subsidy-rates/:id')
  @RequirePermission('finance.agreement.read', 'read')
  locate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.view.locate(a, id, capabilitiesOf(p.permissions));
  }

  @Post('subsidy-agreements/:agreementId/rates')
  @RequirePermission('finance.agreement.use', 'use')
  create(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.rates.create(a, agreementId, parseBody(RateBody, b), capabilitiesOf(p.permissions));
  }

  @Put('subsidy-rates/:id')
  @RequirePermission('finance.agreement.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.rates.update(
      a,
      id,
      parseBody(RateBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('subsidy-rates/:id/transitions/submit')
  @RequirePermission('finance.agreement.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.rates.submit(a, id, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('subsidy-rates/:id/transitions/end-early')
  @RequirePermission('finance.agreement.use', 'use')
  endEarly(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.rates.endEarly(
      a,
      id,
      parseBody(EndEarlyBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }
}
