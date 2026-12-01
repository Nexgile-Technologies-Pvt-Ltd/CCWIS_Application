import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { CaseworkViews } from './casework.views.js';
import { LivingArrangementService } from './living-arrangement.service.js';
import { PlacementService } from './placement.service.js';
import { RemovalService } from './removal.service.js';
import { ServiceCaseService } from './service-case.service.js';
import { ServicePlanService } from './service-plan.service.js';
import { VersionBody } from './service-plan-version.js';
import { ArrangementDetailsBody } from './living-arrangement-form.js';
import { PlacementDetailsBody } from './placement-form.js';
import { RemovalCjamsBody } from './removal-form.js';

const answers = z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]));
const FormBody = z.object({ answers });
const AssignBody = z.object({ workerId: z.string().uuid() });
const ReopenBody = z.object({ reason: z.string().trim().min(5).max(4000) });
const ItemBody = z.object({
  kind: z.enum(['goal', 'objective', 'action']),
  parentId: z.string().uuid().optional(),
  text: z.string().trim().min(3).max(2000),
  responsible: z.string().trim().max(200).optional(),
  beneficiaryPersonIds: z.array(z.string().uuid()).max(20).optional(),
  // Increment 92 (CJAMS).
  code: z.string().trim().min(1).max(64).optional(),
  status: z.string().trim().min(1).max(64).optional(),
  relatedNeeds: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  relatedStrengths: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  responsiblePersonId: z.string().uuid().optional(),
  startOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  comments: z.string().trim().max(4000).optional(),
});

const code = z.string().trim().min(1).max(64);
// Increment 156 (CJAMS Status/Decision dialog): Status* and Decision* required, Review Comments optional.
const ClosureRequestBody = z.object({
  status: code,
  decision: code,
  supervisorId: z.string().uuid().optional(),
  comments: z.string().trim().max(4000).optional(),
});
const instant = z.string().datetime({ offset: true });
// Increment 176: the CJAMS removal form (circumstance answers, removed from, efforts, disability, shelter).
const RemovalBody = RemovalCjamsBody.extend({
  childPersonId: z.string().uuid(),
  removedAt: instant,
  manner: code,
  reasons: z.array(code).min(1).max(40).optional(),
  caretakerStructure: code.optional(),
  // Increment 242 (B4): read from the Court legal custody record when not given.
  legalCustody: code.optional(),
  circumstances: z.string().trim().min(10).max(4000),
  noUnsafeReason: z.string().trim().max(4000).optional(),
  environmentAtRemoval: code.optional(),
});
const ShelterBody = z.object({
  shelterHearingOn: z.string().date(),
  contraryToWelfare: z.boolean(),
  removalNecessary: z.boolean(),
  reasonableEfforts: z.boolean(),
});
const PlacementBody = z.object({
  providerId: z.string().uuid(),
  setting: code.optional(),
  details: PlacementDetailsBody.optional(),
  startAt: instant,
  justification: z.string().trim().max(4000).optional(),
  exceptionReason: z.string().trim().max(4000).optional(),
  location: code.optional(),
  jurisdiction: z.string().trim().max(120).optional(),
});
const ExitBody = z.object({
  exitAt: instant,
  exitReason: code,
  note: z.string().trim().max(4000).optional(),
  transferAgency: code.optional(),
});

export const ArrangementBody = z.object({
  type: code,
  startAt: instant,
  note: z.string().trim().max(4000).optional(),
  // Increment 176 (CJAMS Living Arrangement).
  childPersonId: z.string().uuid().optional(),
  primaryCaregiverPersonId: z.string().uuid().optional(),
  secondaryCaregiverPersonId: z.string().uuid().optional(),
  details: ArrangementDetailsBody.optional(),
});
const ReportBody = z.object({ reportedAt: instant, reference: z.string().trim().min(3).max(200) });
const EndBody = z.object({ endAt: instant, note: z.string().trim().max(4000).optional() });

/** Service cases from a request for services (model2.json `rfs`), explicit commands (§6.8). */
/** Increment 95: the supervisor a plan version goes to (CJAMS). */
const PlanSubmitBody = z.object({ supervisorId: z.string().uuid().optional() });

@Controller('casework')
export class CaseworkController {
  constructor(
    private readonly views: CaseworkViews,
    private readonly cases: ServiceCaseService,
    private readonly plans: ServicePlanService,
    private readonly removals: RemovalService,
    private readonly placements: PlacementService,
    private readonly living: LivingArrangementService,
  ) {}

  @Get('cases')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Query('scope') scope: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const s = parseBody(z.enum(['mine', 'to-be-assigned', 'team']).default('mine'), scope);
    return this.views.list(a, s, capabilitiesOf(p.permissions));
  }

  @Get('cases/:id')
  @RequirePermission('casework.case.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.views.view(a, id, capabilitiesOf(p.permissions));
  }

  @Post('cases/:id/transitions/assign')
  @RequirePermission('casework.case.assign', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cases.assign(a, id, parseBody(AssignBody, b).workerId, capabilitiesOf(p.permissions));
  }

  @Put('cases/:id/closure')
  @RequirePermission('casework.case.use', 'use')
  closure(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const answers = parseBody(FormBody, b).answers;
    return this.cases.saveClosure(a, id, answers, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('cases/:id/transitions/request-closure')
  @RequirePermission('casework.case.use', 'use')
  requestClosure(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cases.requestClosure(
      a,
      id,
      capabilitiesOf(p.permissions),
      parseBody(ClosureRequestBody, b ?? {}),
    );
  }

  @Post('cases/:id/transitions/reopen')
  @RequirePermission('casework.case.assign', 'use')
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cases.reopen(a, id, parseBody(ReopenBody, b).reason, capabilitiesOf(p.permissions));
  }

  @Post('cases/:id/plans')
  @RequirePermission('casework.case.use', 'use')
  startPlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    // Increment 151 (CJAMS Add Service Plan): name, start, end and persons benefiting.
    return this.plans.startVersion(a, id, parseBody(VersionBody, b ?? {}), capabilitiesOf(p.permissions));
  }

  @Post('plans/:planId/items')
  @RequirePermission('casework.case.use', 'use')
  addItem(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.addItem(a, planId, parseBody(ItemBody, b), capabilitiesOf(p.permissions));
  }

  @Post('plans/:planId/items/:itemId/remove')
  @RequirePermission('casework.case.use', 'use')
  removeItem(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.removeItem(a, planId, itemId, capabilitiesOf(p.permissions));
  }

  @Put('plans/:planId/candidacy')
  @RequirePermission('casework.case.use', 'use')
  candidacy(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const answers = parseBody(FormBody, b).answers;
    return this.plans.saveCandidacy(a, planId, answers, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('plans/:planId/transitions/submit')
  @RequirePermission('casework.case.use', 'use')
  submitPlan(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { supervisorId } = parseBody(PlanSubmitBody, b ?? {});
    return this.plans.submit(a, planId, capabilitiesOf(p.permissions), supervisorId);
  }

  @Post('cases/:id/removals')
  @RequirePermission('casework.case.use', 'use')
  recordRemoval(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.removals.record(a, id, parseBody(RemovalBody, b), capabilitiesOf(p.permissions));
  }

  @Put('removals/:removalId')
  @RequirePermission('casework.case.use', 'use')
  updateRemoval(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(RemovalBody, b);
    return this.removals.update(a, removalId, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Put('removals/:removalId/shelter-hearing')
  @RequirePermission('casework.case.use', 'use')
  shelterHearing(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.removals.shelterHearing(
      a,
      removalId,
      parseBody(ShelterBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('removals/:removalId/transitions/submit')
  @RequirePermission('casework.case.use', 'use')
  submitRemoval(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.removals.submit(a, removalId, capabilitiesOf(p.permissions));
  }

  @Post('removals/:removalId/placements')
  @RequirePermission('casework.case.use', 'use')
  place(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.placements.place(a, removalId, parseBody(PlacementBody, b), capabilitiesOf(p.permissions));
  }

  @Post('removals/:removalId/transitions/request-exit')
  @RequirePermission('casework.case.use', 'use')
  requestExit(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.removals.requestExit(a, removalId, parseBody(ExitBody, b), capabilitiesOf(p.permissions));
  }

  @Post('removals/:removalId/living-arrangements')
  @RequirePermission('casework.case.use', 'use')
  startArrangement(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.living.start(a, removalId, parseBody(ArrangementBody, b), capabilitiesOf(p.permissions));
  }

  @Put('living-arrangements/:id/report')
  @RequirePermission('casework.case.use', 'use')
  reportMissing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(ReportBody, b);
    return this.living.recordReport(a, id, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('living-arrangements/:id/end')
  @RequirePermission('casework.case.use', 'use')
  endArrangement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.living.end(a, id, parseBody(EndBody, b), capabilitiesOf(p.permissions));
  }
}
