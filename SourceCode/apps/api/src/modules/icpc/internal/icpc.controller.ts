import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { IcpcAdministration } from './icpc-administration.js';
import { IcpcRequests } from './icpc-requests.js';
import { IcpcRequestExtras } from './icpc-request-extras.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/);
const Details = z.object({
  receivingState: code,
  placementType: code,
  resourceName: z.string().trim().max(200).nullish(),
  resourceAddress: z.string().trim().max(500).nullish(),
});
const NewBody = Details.extend({ childPersonIds: z.array(z.string().uuid()).min(1).max(12) });
const ChecklistBody = z.object({ completedOn: isoDate.nullable(), documentId: z.string().uuid().optional() });
const TransitionBody = z.object({
  reason: z.string().trim().max(2000).optional(),
  // Increment 180 (Form 100B).
  closureReason: code.optional(),
  closureSentOn: isoDate.optional(),
});
const PriorityBody = z.object({
  priority: z.boolean(),
  priorityReason: code.optional(),
  priorityOrderOn: isoDate.optional(),
});
const CopyBody = z.object({ childPersonIds: z.array(z.string().uuid()).max(12).optional() });
const PlacementStatusBody = z.object({
  status: code,
  on: isoDate,
  reason: z.string().trim().max(2000).optional(),
  newPlacement: z.string().trim().max(300).optional(),
  sentOn: isoDate.optional(),
});
const DecisionBody = z.object({
  outcome: z.enum(['approved', 'denied']),
  decisionOn: isoDate,
  note: z.string().trim().min(5).max(2000),
});
const NoteBody = z.object({ note: z.string().trim().min(5).max(2000) });
const CommunicationBody = NoteBody.extend({ direction: z.enum(['sent', 'received']) });

/** Outgoing ICPC requests (increment 49): the family worker's and the compact administrator's routes. */
@Controller('icpc')
export class IcpcController {
  constructor(
    private readonly requests: IcpcRequests,
    private readonly admin: IcpcAdministration,
    private readonly extras: IcpcRequestExtras,
  ) {}

  @Get('cases/:caseId/requests')
  @RequirePermission('icpc.request.read', 'read')
  view(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.requests.view(a, caseId, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/requests')
  @RequirePermission('icpc.request.use', 'use')
  create(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const body = parseBody(NewBody, b);
    return this.requests.create(
      a,
      caseId,
      {
        ...body,
        resourceName: body.resourceName ?? undefined,
        resourceAddress: body.resourceAddress ?? undefined,
      },
      capabilitiesOf(p.permissions),
    );
  }

  @Put('requests/:id')
  @RequirePermission('icpc.request.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const body = parseBody(Details, b);
    return this.requests.update(
      a,
      id,
      { ...body, resourceName: body.resourceName ?? null, resourceAddress: body.resourceAddress ?? null },
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  /** The family worker or the compact administrator, as the agency's setting says (Q49-2). */
  @Put('requests/:id/checklist/:key')
  @RequirePermission('icpc.request.read', 'read')
  checklist(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key') key: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const item = parseBody(ChecklistBody, b);
    return this.requests.checklist(a, id, key, item, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('requests/:id/transitions/:action')
  @RequirePermission('icpc.request.use', 'use')
  transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('action') action: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const which = parseBody(z.enum(['submit', 'close', 'reopen']), action);
    const body = parseBody(TransitionBody, b ?? {});
    return this.requests.transition(a, id, which, body.reason, capabilitiesOf(p.permissions), {
      closureReason: body.closureReason,
      closureSentOn: body.closureSentOn,
    });
  }

  /** Increment 180: a priority request under ICPC Regulation No. 7 (Form 101). */
  @Put('requests/:id/priority')
  @RequirePermission('icpc.request.use', 'use')
  priority(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const body = parseBody(PriorityBody, b);
    return this.extras.priority(a, id, body, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  /** Increment 180: copy a request into a new draft. */
  @Post('requests/:id/copy')
  @RequirePermission('icpc.request.use', 'use')
  copy(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.extras.copy(
      a,
      id,
      parseBody(CopyBody, b ?? {}).childPersonIds,
      capabilitiesOf(p.permissions),
    );
  }

  /** Increment 180 (Form 100B): the placement made, changed or ended. */
  @Put('requests/:id/placement-status')
  @RequirePermission('icpc.request.use', 'use')
  placementStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const body = parseBody(PlacementStatusBody, b);
    return this.extras.placementStatus(a, id, body, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Get('requests')
  @RequirePermission('icpc.request.approve', 'use')
  list(@CurrentActor() a: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.admin.list(a, capabilitiesOf(p.permissions));
  }

  @Post('requests/:id/decision')
  @RequirePermission('icpc.request.approve', 'use')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.admin.decide(a, id, parseBody(DecisionBody, b), capabilitiesOf(p.permissions));
  }

  @Post('requests/:id/resend')
  @RequirePermission('icpc.request.approve', 'use')
  resend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.admin.resend(a, id, parseBody(NoteBody, b).note, capabilitiesOf(p.permissions));
  }

  @Post('requests/:id/communications')
  @RequirePermission('icpc.request.approve', 'use')
  communicate(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.admin.communicate(a, id, parseBody(CommunicationBody, b));
  }
}
