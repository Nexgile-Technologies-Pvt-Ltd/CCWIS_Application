import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { IcpcIncoming } from './icpc-incoming.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/);
const RegisterBody = z.object({
  sendingState: code,
  sendingReference: z.string().trim().max(100).optional(),
  receivedOn: isoDate,
  placementType: code,
  resourceName: z.string().trim().min(2).max(200),
  resourceAddress: z.string().trim().max(500).optional(),
  children: z
    .array(
      z.object({
        givenName: z.string().trim().min(1).max(100),
        familyName: z.string().trim().min(1).max(100),
        birthDate: isoDate.optional(),
      }),
    )
    .min(1)
    .max(12),
});
const AssignBody = z.object({ workerId: z.string().uuid() });
const HomeStudyBody = z.object({
  completedOn: isoDate,
  recommendation: z.enum(['approve', 'deny']),
  note: z.string().trim().min(10).max(4000),
});
const DecisionBody = z.object({
  outcome: z.enum(['approve', 'deny']),
  decisionOn: isoDate,
  note: z.string().trim().min(5).max(2000),
  /** Increment 62: the supervisor of the courtesy-supervision case an approval opens. */
  supervisorId: z.string().uuid().optional(),
});
const SupervisionBody = z.object({ on: isoDate, note: z.string().trim().min(10).max(4000) });
const CloseBody = z.object({ reason: z.string().trim().min(5).max(2000) });

/** Incoming ICPC requests (increment 50): the compact administrator's and the local worker's routes. */
@Controller('icpc/incoming')
export class IcpcIncomingController {
  constructor(private readonly incoming: IcpcIncoming) {}

  @Get()
  @RequirePermission('icpc.request.read', 'read')
  list(@CurrentActor() a: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.incoming.list(a, capabilitiesOf(p.permissions));
  }

  @Get('supervisors')
  @RequirePermission('icpc.request.approve', 'use')
  supervisors(@CurrentActor() a: ActorContext) {
    return this.incoming.supervisors(a);
  }

  @Post()
  @RequirePermission('icpc.request.approve', 'use')
  register(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.incoming.register(a, parseBody(RegisterBody, b));
  }

  @Post(':id/assign')
  @RequirePermission('icpc.request.approve', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.incoming.assign(a, id, parseBody(AssignBody, b).workerId, capabilitiesOf(p.permissions));
  }

  @Post(':id/home-study')
  @RequirePermission('icpc.request.use', 'use')
  homeStudy(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.incoming.homeStudy(a, id, parseBody(HomeStudyBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/decision')
  @RequirePermission('icpc.request.approve', 'use')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.incoming.decide(a, id, parseBody(DecisionBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/supervision')
  @RequirePermission('icpc.request.use', 'use')
  supervision(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.incoming.supervision(a, id, parseBody(SupervisionBody, b));
  }

  @Post(':id/close')
  @RequirePermission('icpc.request.read', 'read')
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.incoming.close(a, id, parseBody(CloseBody, b).reason, capabilitiesOf(p.permissions));
  }
}
