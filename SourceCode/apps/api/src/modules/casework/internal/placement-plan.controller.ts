import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { PlacementPlanService } from './placement-plan.service.js';
import { loadRemoval } from './removal.store.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const FormBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});
const SignaturesBody = z.object({
  signatures: z
    .array(
      z.object({
        role: z.string().regex(/^[a-z][a-z0-9-]*$/),
        name: z.string().trim().min(2).max(200),
        signedOn: isoDate.optional(),
        notSignedReason: z.string().trim().max(1000).optional(),
      }),
    )
    .max(20),
});
const CourtBody = z.object({ approvedOn: isoDate });

/**
 * Out-of-home placement plans of a removal (increment 28), explicit commands (§6.8). Increment 132
 * (F4 phase 1): each PUT accepts an optional If-Match with the plan's version.
 */
@Controller('casework')
export class PlacementPlanController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: PlacementPlanService,
  ) {}

  @Get('removals/:removalId/placement-plans')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const removal = await loadRemoval(tx, removalId);
      await assertCanRead(tx, await loadCase(tx, removal.caseId), a, capabilitiesOf(p.permissions));
      return this.plans.list(tx, removal);
    });
  }

  @Post('removals/:removalId/placement-plans')
  @RequirePermission('casework.case.use', 'use')
  start(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.start(a, removalId, capabilitiesOf(p.permissions));
  }

  @Put('placement-plans/:planId/form')
  @RequirePermission('casework.case.use', 'use')
  form(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.saveForm(
      a,
      planId,
      parseBody(FormBody, b).answers,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Put('placement-plans/:planId/signatures')
  @RequirePermission('casework.case.use', 'use')
  signatures(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.saveSignatures(
      a,
      planId,
      parseBody(SignaturesBody, b).signatures,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('placement-plans/:planId/transitions/complete')
  @RequirePermission('casework.case.use', 'use')
  complete(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.complete(a, planId, capabilitiesOf(p.permissions));
  }

  @Put('placement-plans/:planId/court-approval')
  @RequirePermission('casework.case.use', 'use')
  court(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.courtApproval(
      a,
      planId,
      parseBody(CourtBody, b).approvedOn,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }
}
