import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { CreditChecks } from './credit-checks.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ValidateBody = z.object({
  method: z.enum(['ssn', 'alternative']),
  note: z.string().trim().max(2000).optional(),
});
const ResultBody = z.object({
  bureau: z.string().regex(/^[a-z][a-z0-9-]*$/),
  outcome: z.enum(['no-record', 'record', 'failed']),
  note: z.string().trim().max(2000).optional(),
});
const ReviewBody = z.object({
  reviewedOn: isoDate,
  note: z.string().trim().min(10).max(4000),
  disputeFiledOn: isoDate.optional(),
  disputeNote: z.string().trim().max(4000).optional(),
});

/** Youth credit checks (increment 51): the state batch administrator's and the family worker's routes. */
@Controller('casework')
export class CreditCheckController {
  constructor(private readonly checks: CreditChecks) {}

  @Get('credit-checks')
  @RequirePermission('casework.credit-check.batch', 'use')
  list(@CurrentActor() a: ActorContext) {
    return this.checks.list(a);
  }

  @Post('credit-checks/identify')
  @RequirePermission('casework.credit-check.batch', 'use')
  identify(@CurrentActor() a: ActorContext) {
    return this.checks.identify(a);
  }

  @Post('credit-checks/batch')
  @RequirePermission('casework.credit-check.batch', 'use')
  batch(@CurrentActor() a: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.checks.submitBatch(a, capabilitiesOf(p.permissions));
  }

  @Post('credit-checks/:id/results')
  @RequirePermission('casework.credit-check.batch', 'use')
  result(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.checks.recordResult(a, id, parseBody(ResultBody, b), capabilitiesOf(p.permissions));
  }

  @Post('credit-checks/:id/resubmit')
  @RequirePermission('casework.credit-check.batch', 'use')
  resubmit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.checks.resubmit(a, id, capabilitiesOf(p.permissions));
  }

  @Get('cases/:caseId/credit-checks')
  @RequirePermission('casework.credit-check.read', 'read')
  forCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.checks.forCase(a, caseId, capabilitiesOf(p.permissions));
  }

  @Post('credit-checks/:id/identity')
  @RequirePermission('casework.credit-check.use', 'use')
  validate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.checks.validate(a, id, parseBody(ValidateBody, b), capabilitiesOf(p.permissions));
  }

  @Post('credit-checks/:id/review')
  @RequirePermission('casework.credit-check.use', 'use')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.checks.review(a, id, parseBody(ReviewBody, b), capabilitiesOf(p.permissions));
  }
}
