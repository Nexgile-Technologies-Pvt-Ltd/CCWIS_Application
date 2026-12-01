import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SubsidySuspensionView } from './subsidy-suspension-view.js';
import { SubsidySuspensions } from './subsidy-suspensions.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SuspensionBody = z.object({
  reason: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/),
  fromOn: isoDate,
  toOn: isoDate.nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});
const ForCaseQuery = z.object({
  childPersonId: z.string().uuid(),
  program: z.enum(['guardianship', 'adoption']),
});

/**
 * Increment 278 (GAP4-7…4-12, GAP4-25, GAP4-33…4-36): the suspensions of payments of guardianship
 * and adoption subsidy agreements. A new suspension or a change is sent for approval as it is saved
 * (the video's SUBMIT FOR APPROVAL); the supervisor decides through the approval inbox (or the step,
 * which uses the same decision endpoint).
 */
@Controller('finance')
export class SubsidySuspensionController {
  constructor(
    private readonly suspensions: SubsidySuspensions,
    private readonly view: SubsidySuspensionView,
  ) {}

  @Get('cases/:caseId/subsidy-suspensions')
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

  @Get('subsidy-suspensions/:id')
  @RequirePermission('finance.agreement.read', 'read')
  locate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.view.locate(a, id, capabilitiesOf(p.permissions));
  }

  @Post('subsidy-agreements/:agreementId/suspensions')
  @RequirePermission('finance.agreement.use', 'use')
  create(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.suspensions.create(
      a,
      agreementId,
      parseBody(SuspensionBody, b),
      capabilitiesOf(p.permissions),
    );
  }

  @Put('subsidy-suspensions/:id')
  @RequirePermission('finance.agreement.use', 'use')
  change(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.suspensions.change(
      a,
      id,
      parseBody(SuspensionBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }
}
