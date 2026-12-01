import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ReportDecisionService } from './report-decision.service.js';
import { ReportDetailsService } from './report-details.service.js';
import { ReportDraftDeleteService } from './report-draft-delete.js';
import { ReportHouseholdService } from './report-household.js';
import { ReportService } from './report.service.js';
import { ReportViews } from './report.views.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().trim().max(max);

const CreateBody = z.object({
  channel: code,
  purpose: code.optional(),
  receivedAt: z.string().datetime({ offset: true }).optional(),
});
const DetailsBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});
const PatchBody = z
  .object({
    channel: code,
    receivedAt: z.string().datetime({ offset: true }),
    reporterName: text(120).nullable(),
    reporterRelationship: text(80).nullable(),
    reporterMandated: z.boolean(),
    anonymous: z.boolean(),
    reporterRole: code.nullable(),
    reporterUnknown: z.boolean(),
    acknowledgementLetter: z.boolean(),
    incidentDateApproximate: z.boolean(),
    restricted: z.boolean(),
    reporterDetails: z
      .object({
        title: text(20).nullable(),
        givenName: text(60).nullable(),
        middleName: text(60).nullable(),
        familyName: text(60).nullable(),
        organization: text(120).nullable(),
        phone: text(30).nullable(),
        phoneExt: text(10).nullable(),
        email: z.string().trim().email().max(120).nullable(),
        line1: text(120).nullable(),
        line2: text(120).nullable(),
        city: text(60).nullable(),
        state: text(30).nullable(),
        /** Increment 148 (CJAMS reporter "County" list). */
        county: text(80).nullable(),
        postalCode: text(12).nullable(),
        /** Increment 173 (CJAMS I&R "Refuses to share Zipcode"). */
        zipRefused: z.enum(['yes']).nullable(),
      })
      .partial()
      .strict()
      .nullable(),
    incidentDate: date.nullable(),
    incidentLocation: text(200).nullable(),
    /** CPS-012 (client defects 2026-11): the incident's street address on the allegation screen. */
    incidentAddress: text(500).nullable(),
    county: text(80).nullable(),
    narrative: text(20000).nullable(),
    /** Increment 148 (CJAMS rich-text NARRATIVE and History Clearance Information); sanitised by the service. */
    narrativeHtml: z.string().max(60000).nullable(),
    historyClearanceInfo: z.string().max(60000).nullable(),
    immediateCriteria: z.array(code).max(10),
    childFatality: z.boolean(),
    traffickingConcern: z.boolean(),
    providerInvolved: z.boolean(),
    /** CPS-021 (client defects 2026-11): the Decision tab's Status and recommendations, saved before submit. */
    workerStatus: code,
    intakeRecommendations: z.record(z.string().max(80), code),
  })
  .partial()
  .strict();
const HohBody = z.object({ participantId: z.string().uuid().nullable() });
const ParticipantBody = z.object({
  personId: z.string().uuid(),
  roles: z.array(code).min(1),
  /** Increment 143 (CJAMS "Person Role*"): required. */
  personRole: code,
  relationshipToVictim: code.optional(),
});
const PersonRoleBody = z.object({ personRole: code });
/** CPS-005: the roles of a person already on the report. */
const RolesBody = z.object({ roles: z.array(code).min(1).max(10) });
const AllegationBody = z.object({
  victimParticipantId: z.string().uuid(),
  maltreatorParticipantId: z.string().uuid(),
  type: code,
  subtype: code.optional(),
  incidentDate: date.optional(),
  injuryDetails: text(2000).optional(),
  /** CPS-038: where this allegation happened (allegations on one report can differ). */
  incidentLocation: text(500).optional(),
  incidentAddress: text(500).optional(),
});
const SubmitBody = z.object({
  delayReason: text(2000).optional(),
  supervisorId: z.string().uuid().optional(),
  /** Increment 126 (CJAMS): the worker's recommendation where no screening tool applies. */
  recommendation: z.object({ code, note: text(2000).optional() }).optional(),
  /** Increment 148 (CJAMS Decision tab): the worker's Status and the recommendation per sub-type. */
  workerStatus: code.optional(),
  intakeRecommendations: z.record(z.string().max(80), code).optional(),
});
const DecisionBody = z.object({
  decision: z.enum(['screen-in', 'screen-out', 'return']),
  workerId: z.string().uuid().optional(),
  pathway: code.optional(),
  responseHours: z.number().int().min(0).max(720).optional(),
  reason: text(500).optional(),
  note: text(2000).optional(),
  delayReason: text(2000).optional(),
  /** Increment 190 (ROH-18): the supervisor's Decision "Status" ("Accepted"). */
  supervisorStatus: code.optional(),
});
const OverrideBody = z.object({
  action: z.enum(['override-screen-out', 'override-return']),
  reason: text(2000).min(5),
});

/** CPS-IR stages 1–2: guided intake and the screening decision (explicit commands, §6.8). */
@Controller('intake/reports')
export class ReportController {
  constructor(
    private readonly reports: ReportService,
    private readonly decisions: ReportDecisionService,
    private readonly views: ReportViews,
    private readonly detailsService: ReportDetailsService,
    private readonly household: ReportHouseholdService,
    private readonly drafts: ReportDraftDeleteService,
  ) {}

  @Get()
  @RequirePermission('intake.report.read', 'read')
  list(
    @Query('scope') scope: string | undefined,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.views.list(
      actor,
      parseBody(z.enum(['mine', 'pending', 'recent']).default('mine'), scope),
      capabilitiesOf(p.permissions),
    );
  }

  @Get(':id')
  @RequirePermission('intake.report.read', 'read')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.views.view(actor, id, capabilitiesOf(p.permissions));
  }

  @Post()
  @RequirePermission('intake.report.use', 'use')
  create(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.reports.create(actor, parseBody(CreateBody, body));
  }

  /** The details form the report's purpose records (information and referral). */
  @Put(':id/details')
  @RequirePermission('intake.report.use', 'use')
  details(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.detailsService.save(actor, id, parseBody(DetailsBody, body).answers, parseIfMatch(ifMatch));
  }

  /** Draft data only, on a draft the caller may edit (§6.8); never the status. */
  @Patch(':id')
  @RequirePermission('intake.report.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.reports.update(actor, id, parseIfMatch(ifMatch), parseBody(PatchBody, body));
  }

  /** Increment 87 (CJAMS): the head of household, one per report. */
  @Put(':id/head-of-household')
  @RequirePermission('intake.report.use', 'use')
  headOfHousehold(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.household.setHeadOfHousehold(
      actor,
      id,
      parseBody(HohBody, body).participantId,
      parseIfMatch(ifMatch),
    );
  }

  @Post(':id/participants')
  @RequirePermission('intake.report.use', 'use')
  addParticipant(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.household.addParticipant(actor, id, parseBody(ParticipantBody, body));
  }

  /** Increment 143 (CJAMS EDIT PERSON INVOLVED): change a person's Person Role (In household / Other). */
  @Put(':id/participants/:participantId/person-role')
  @RequirePermission('intake.report.use', 'use')
  personRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.household.setPersonRole(
      actor,
      id,
      participantId,
      parseBody(PersonRoleBody, body).personRole,
      parseIfMatch(ifMatch),
    );
  }

  /** CPS-005 (client defects 2026-11): change the roles of a person on the report (several allowed). */
  @Put(':id/participants/:participantId/roles')
  @RequirePermission('intake.report.use', 'use')
  roles(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.household.setRoles(
      actor,
      id,
      participantId,
      parseBody(RolesBody, body).roles,
      parseIfMatch(ifMatch),
    );
  }

  @Post(':id/participants/:participantId/remove')
  @RequirePermission('intake.report.use', 'use')
  removeParticipant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.reports.removeParticipant(actor, id, participantId);
  }

  @Post(':id/allegations')
  @RequirePermission('intake.report.use', 'use')
  addAllegation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.reports.addAllegation(actor, id, parseBody(AllegationBody, body));
  }

  @Post(':id/allegations/:allegationId/remove')
  @RequirePermission('intake.report.use', 'use')
  removeAllegation(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.reports.removeAllegation(actor, id, allegationId);
  }

  @Get(':id/screening')
  @RequirePermission('intake.report.read', 'read')
  screening(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.reports.preview(actor, id);
  }

  /** CPS-040: delete a draft intake (the worker whose draft it is; kept, marked deleted, audited). */
  @Delete(':id')
  @RequirePermission('intake.report.use', 'use')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.drafts.remove(actor, id, parseIfMatch(ifMatch));
  }

  @Post(':id/transitions/submit')
  @RequirePermission('intake.report.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const b = parseBody(SubmitBody, body ?? {});
    return this.reports.submit(
      actor,
      id,
      parseIfMatch(ifMatch),
      b.delayReason,
      capabilitiesOf(p.permissions),
      b.supervisorId,
      b.recommendation,
      { workerStatus: b.workerStatus, intakeRecommendations: b.intakeRecommendations },
    );
  }

  @Post(':id/decision')
  @RequirePermission('intake.report.decide', 'use')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.decisions.decide(
      actor,
      id,
      parseIfMatch(ifMatch),
      parseBody(DecisionBody, body),
      capabilitiesOf(p.permissions),
    );
  }

  @Post(':id/override')
  @RequirePermission('intake.report.decide', 'use')
  override(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.decisions.override(
      actor,
      id,
      parseIfMatch(ifMatch),
      parseBody(OverrideBody, body),
      capabilitiesOf(p.permissions),
    );
  }
}
