import { Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { CourtService } from './court.service.js';
import { CourtViews } from './court.views.js';
import { CourtRecordsService } from './court-records.service.js';
import { PetitionDetailsBody } from './court-petition.js';
import { CourtCaseBody, CourtFilingService, PetitionUpdateBody } from './court-filing.service.js';
import {
  CustodyDetailsBody,
  HearingDetailsBody,
  OrderDetailsBody,
  RightsDetailsBody,
} from './court-cjams.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const instant = z.string().datetime({ offset: true });
const code = z.string().trim().min(1).max(64);
const note = z.string().trim().max(4000).optional();
// Increment 189 (ADP-9): several children, other clients and the CJAMS petition details.
const PetitionBody = z
  .object({
    childPersonId: z.string().uuid().optional(),
    childPersonIds: z.array(z.string().uuid()).max(20).optional(),
    otherClientPersonIds: z.array(z.string().uuid()).max(40).optional(),
    type: code,
    filedOn: isoDate,
    court: z.string().trim().min(2).max(200),
    docketNumber: z.string().trim().max(60).optional(),
    note,
    details: PetitionDetailsBody.optional(),
  })
  .refine((b) => b.childPersonId || b.childPersonIds?.length, {
    path: ['childPersonIds'],
    message: 'Choose the child or children the petition is for',
  });
const HearingBody = z.object({
  type: code,
  scheduledAt: instant,
  judge: z.string().trim().max(120).optional(),
  details: HearingDetailsBody.optional(),
  // Increment 241 (OOH-12): the court case number the hearing is heard under.
  courtCaseId: z.string().uuid().optional(),
});
const OutcomeBody = z.object({
  // Increment 241 (Q-A9): Scheduled saves the details of a hearing still to be held.
  status: z.enum(['scheduled', 'held', 'continued', 'cancelled']),
  anotherHearing: z.enum(['yes', 'no']).optional(),
  heldAt: instant.optional(),
  judge: z.string().trim().max(120).optional(),
  continuanceReason: z.string().trim().max(1000).optional(),
  continuedTo: instant.optional(),
  note,
  // Increment 177 (CJAMS Update Hearing).
  details: HearingDetailsBody.optional(),
  nextHearing: z.object({ scheduledAt: instant, type: code }).optional(),
});
const OrderBody = z.object({
  orderedOn: isoDate,
  // Increment 177: the order type follows from the CJAMS hearing outcomes when not given.
  type: code.optional(),
  outcomes: z.array(code).max(20).optional(),
  removalId: z.string().uuid().optional(),
  details: OrderDetailsBody.optional(),
  contraryToWelfare: z.boolean().optional(),
  reasonableEffortsPrevent: z.boolean().optional(),
  reasonableEffortsPermanency: z.boolean().optional(),
  bestInterest: z.boolean().optional(),
  permanencyGoal: code.optional(),
  qrtpDecision: code.optional(),
  noEffortsAcknowledged: z.boolean().optional(),
  note,
});
const CustodyBody = z.object({
  childPersonId: z.string().uuid(),
  custodian: code,
  custodianName: z.string().trim().max(200).optional(),
  fromOn: isoDate,
  toOn: isoDate.optional(),
  custodianPersonId: z.string().uuid().optional(),
  details: CustodyDetailsBody.optional(),
});
const RightsBody = z.object({
  childPersonId: z.string().uuid(),
  parentPersonId: z.string().uuid(),
  // Increment 177: a denied TPR has no status.
  status: code.optional(),
  effectiveOn: isoDate,
  appealed: z.boolean().optional(),
  decision: z.enum(['granted', 'denied']).optional(),
  details: RightsDetailsBody.optional(),
});
const RightsUpdateBody = z.object({ details: RightsDetailsBody });
// Increment 227: the reason a custody record is deleted (audited).
const DeleteReasonBody = z.object({ reason: z.string().trim().min(1).max(1000) });

/** Court on a service case (model2.json `court`; increment 11), explicit commands (§6.8). */
@Controller('court')
export class CourtController {
  constructor(
    private readonly views: CourtViews,
    private readonly court: CourtService,
    private readonly records: CourtRecordsService,
    private readonly filing: CourtFilingService,
  ) {}

  @Get('cases/:caseId')
  @RequirePermission('court.record.read', 'read')
  view(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.views.view(a, caseId, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/petitions')
  @RequirePermission('court.record.use', 'use')
  petition(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(PetitionBody, b);
    const childPersonId = input.childPersonId ?? input.childPersonIds?.[0] ?? '';
    return this.court.petition(a, caseId, { ...input, childPersonId }, capabilitiesOf(p.permissions));
  }

  @Post('petitions/:id/hearings')
  @RequirePermission('court.record.use', 'use')
  hearing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.court.scheduleHearing(a, id, parseBody(HearingBody, b), capabilitiesOf(p.permissions));
  }

  @Post('hearings/:id/outcome')
  @RequirePermission('court.record.use', 'use')
  outcome(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.court.recordOutcome(a, id, parseBody(OutcomeBody, b), capabilitiesOf(p.permissions));
  }

  @Post('hearings/:id/order')
  @RequirePermission('court.record.use', 'use')
  order(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.court.order(a, id, parseBody(OrderBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 267 (ADP1-24): the TPR detail pre-fill after a TPR order (one entry per parent). */
  @Get('orders/:id/tpr-prefill')
  @RequirePermission('court.record.use', 'use')
  tprPrefill(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.views.tprPrefill(a, id, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/custody')
  @RequirePermission('court.record.use', 'use')
  custody(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.records.custody(a, caseId, parseBody(CustodyBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 227 (OOH-D-12): correct a custody record, the end date included (If-Match). */
  @Put('cases/:caseId/custody/:id')
  @RequirePermission('court.record.use', 'use')
  updateCustody(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(CustodyBody, b);
    return this.records.updateCustody(
      a,
      caseId,
      id,
      input,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  /** Increment 227 (OOH-D-12): delete a mistaken custody record (soft delete, reason; If-Match). */
  @Delete('cases/:caseId/custody/:id')
  @RequirePermission('court.record.use', 'use')
  deleteCustody(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { reason } = parseBody(DeleteReasonBody, b);
    return this.records.deleteCustody(
      a,
      caseId,
      id,
      reason,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('cases/:caseId/parental-rights')
  @RequirePermission('court.record.use', 'use')
  rights(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.records.parentalRights(a, caseId, parseBody(RightsBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 177: the TPR details and the appeal block (If-Match). */
  @Put('parental-rights/:id')
  @RequirePermission('court.record.use', 'use')
  updateRights(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(RightsUpdateBody, b);
    return this.records.updateRights(a, id, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  /** Increment 241 (OOH-12): the court case numbers of the case (the Court case numbers dialog). */
  @Get('cases/:caseId/court-cases')
  @RequirePermission('court.record.read', 'read')
  courtCases(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.views.courtCases(a, caseId, capabilitiesOf(p.permissions));
  }

  /** Increment 241 (OOH-12): a court case number: Client, number, Start and End Date. */
  @Post('cases/:caseId/court-cases')
  @RequirePermission('court.record.use', 'use')
  addCourtCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.filing.addCourtCase(a, caseId, parseBody(CourtCaseBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 241 (OOH-11): the Court Petition ID and the other details of a petition (If-Match). */
  @Put('petitions/:id')
  @RequirePermission('court.record.use', 'use')
  updatePetition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(PetitionUpdateBody, b);
    return this.filing.updatePetition(a, id, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }
}
