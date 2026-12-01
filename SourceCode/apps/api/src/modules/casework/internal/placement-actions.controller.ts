import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ArrangementBody } from './casework.controller.js';
import { LivingArrangementService } from './living-arrangement.service.js';
import { PlacementActions } from './placement-actions.js';
import { PlacementDetailsBody } from './placement-form.js';

const code = z.string().trim().min(1).max(64);
const instant = z.string().datetime({ offset: true });
const ExitBody = z.object({
  exitAt: instant,
  exitType: code,
  exitReason: code,
  comments: z.string().trim().max(4000).optional(),
  transferAgency: code.optional(),
  // Increment 266 (GAP2-31, ADP4-11): luggage before the removal was exited; least restrictive.
  luggage: z
    .object({ had: z.enum(['yes', 'no']), comments: z.string().trim().max(4000).optional() })
    .optional(),
  justification: z.string().trim().max(4000).optional(),
});
const EditBody = z.object({
  startAt: instant,
  endAt: instant.optional(),
  setting: code,
  justification: z.string().trim().max(4000).optional(),
  location: code.optional(),
  jurisdiction: z.string().trim().max(120).optional(),
  details: PlacementDetailsBody.optional(),
});
const VoidBody = z.object({ reason: z.string().trim().min(5).max(4000) });
/** Increment 229: a correction keeps the child. */
const ArrangementEditBody = ArrangementBody.omit({ childPersonId: true });

/**
 * Increment 176: the CJAMS placement row actions (exit, edit, void, resubmit after a return) and a
 * living arrangement recorded on the case without a removal (FD 15 ¶207).
 */
@Controller('casework')
export class PlacementActionsController {
  constructor(
    private readonly actions: PlacementActions,
    private readonly living: LivingArrangementService,
  ) {}

  @Put('placements/:id')
  @RequirePermission('casework.case.use', 'use')
  edit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(EditBody, b);
    return this.actions.edit(a, id, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('placements/:id/transitions/resubmit')
  @RequirePermission('casework.case.use', 'use')
  resubmit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.actions.resubmit(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 266: the Exit form's exit types, reasons per type, date bounds and agreement start. */
  @Get('placements/:id/exit-options')
  @RequirePermission('casework.case.use', 'use')
  exitOptions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.actions.exitOptions(a, id, capabilitiesOf(p.permissions));
  }

  @Post('placements/:id/transitions/request-exit')
  @RequirePermission('casework.case.use', 'use')
  requestExit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.actions.requestExit(a, id, parseBody(ExitBody, b), capabilitiesOf(p.permissions));
  }

  @Post('placements/:id/transitions/request-void')
  @RequirePermission('casework.case.use', 'use')
  requestVoid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.actions.requestVoid(a, id, parseBody(VoidBody, b), capabilitiesOf(p.permissions));
  }

  @Post('cases/:id/living-arrangements')
  @RequirePermission('casework.case.use', 'use')
  startOnCase(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.living.startOnCase(a, id, parseBody(ArrangementBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 229 (OOH-D-42): the worker corrects an arrangement in Review or returned. */
  @Put('living-arrangements/:id')
  @RequirePermission('casework.case.use', 'use')
  editArrangement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(ArrangementEditBody, b);
    return this.living.update(a, id, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  /** Increment 229 (OOH-D-42): a returned arrangement sent to the supervisor again. */
  @Post('living-arrangements/:id/resubmit')
  @RequirePermission('casework.case.use', 'use')
  resubmitArrangement(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.living.resubmit(a, id, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }
}
