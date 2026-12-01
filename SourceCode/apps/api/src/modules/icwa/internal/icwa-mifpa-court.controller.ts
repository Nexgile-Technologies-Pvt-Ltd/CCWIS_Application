import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { IcwaAccess } from './icwa-access.js';
import { IcwaActiveEfforts } from './icwa-active-efforts.service.js';
import { IcwaPreferences } from './icwa-preferences.service.js';
import { IcwaWitnessConsent } from './icwa-witness-consent.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const text = (max: number) => z.string().trim().max(max).optional();
const uuid = z.string().uuid();

const EffortBody = z.object({
  caseId: uuid,
  effortOn: isoDate,
  element: code,
  description: z.string().trim().min(5).max(4000),
  partners: text(300),
  familyResponse: text(2000),
  outcome: text(2000),
  contactId: uuid.optional(),
  siblingIds: z.array(uuid).max(12).optional(),
});
const PeriodBody = z.object({ caseId: uuid, periodFrom: isoDate, periodTo: isoDate });
const DeterminationBody = z.object({
  adequacy: code,
  determinedBy: code,
  hearingId: uuid.optional(),
  determinedOn: isoDate,
  distinctFromReasonable: z.boolean(),
  note: text(2000),
});
const PreferenceBody = z.object({
  caseId: uuid,
  placementId: uuid.optional(),
  placedOn: isoDate,
  proceeding: z.enum(['temporary', 'permanency']),
  orderSource: z.enum(['state', 'tribe']),
  tribeOrder: z.array(code).max(10).optional(),
  category: code,
  searchOn: isoDate.optional(),
  searchNote: text(2000),
  extendedFamilyConsidered: z.boolean().optional(),
  tribalHomeConsidered: z.boolean().optional(),
  preferenceConsidered: z.boolean().optional(),
  higherAvailable: z.boolean().optional(),
  goodCause: code.optional(),
  goodCauseNote: text(2000),
  courtFindingOn: isoDate.optional(),
});
const FindingBody = z.object({ courtFindingOn: isoDate });
const TribalInputBody = z.object({ tribalInput: code, tribalInputOn: isoDate, note: text(2000) });
const WitnessBody = z.object({
  caseId: uuid,
  fullName: z.string().trim().min(2).max(200),
  tribe: code.optional(),
  organization: text(200),
  contact: text(300),
  qualification: code,
  diligentEfforts: text(2000),
  proceeding: code,
  hearingId: uuid.optional(),
  exceptionReason: text(1000),
  notAssignedCaseworker: z.boolean(),
});
const TestimonyBody = z.object({
  testimonyOn: isoDate,
  summary: z.string().trim().min(5).max(4000),
  documentId: uuid.optional(),
});
const ConsentBody = z.object({
  caseId: uuid,
  consentingPersonId: uuid,
  consentBy: code,
  consentType: code,
  consentOn: isoDate,
  judge: z.string().trim().min(2).max(200),
  court: z.string().trim().min(2).max(200),
  explainedIn: code,
  interpreterLanguage: text(80),
  documentId: uuid.optional(),
  note: text(2000),
});
const DecreeBody = z.object({ finalDecreeOn: isoDate });
const WithdrawBody = z.object({ withdrawnOn: isoDate, childReturnedOn: isoDate.optional() });

/**
 * Increment 179 (MIFPA): active efforts (Minn. Stat. 260.762), placement preferences (260.773),
 * qualified expert witnesses (260.771 subd. 6) and voluntary consent (25 U.S.C. 1913).
 */
@Controller('icwa')
export class IcwaMifpaCourtController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    private readonly efforts: IcwaActiveEfforts,
    private readonly preferences: IcwaPreferences,
    private readonly court: IcwaWitnessConsent,
  ) {}

  /** Active efforts, placement preferences, expert witnesses and consents of the child. */
  @Get('children/:id/mifpa')
  @RequirePermission('icwa.record.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.access.assertRead(tx, id, capabilitiesOf(p.permissions), p.permissions);
      return {
        activeEfforts: await this.efforts.view(tx, id),
        preferences: await this.preferences.list(tx, id),
        witnesses: await this.court.witnesses(tx, id),
        consents: await this.court.consents(tx, id),
      };
    });
  }

  @Post('children/:id/active-efforts')
  @RequirePermission('icwa.record.use', 'use')
  effort(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.efforts.record(a, id, parseBody(EffortBody, b));
  }

  @Post('children/:id/active-effort-periods')
  @RequirePermission('icwa.record.use', 'use')
  period(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.efforts.openPeriod(a, id, parseBody(PeriodBody, b));
  }

  @Put('active-effort-periods/:id/determination')
  @RequirePermission('icwa.record.use', 'use')
  determine(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.efforts.determine(a, id, parseBody(DeterminationBody, b), parseIfMatch(ifMatch));
  }

  @Post('active-effort-periods/:id/complete')
  @RequirePermission('icwa.record.use', 'use')
  complete(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.efforts.complete(a, id);
  }

  @Post('children/:id/placement-preferences')
  @RequirePermission('icwa.record.use', 'use')
  preference(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.preferences.record(a, id, parseBody(PreferenceBody, b));
  }

  @Put('placement-preferences/:id/finding')
  @RequirePermission('icwa.record.use', 'use')
  finding(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.preferences.finding(a, id, parseBody(FindingBody, b), parseIfMatch(ifMatch));
  }

  @Put('placement-preferences/:id/tribal-input')
  @RequirePermission('icwa.record.use', 'use')
  tribalInput(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.preferences.tribalInput(a, id, parseBody(TribalInputBody, b), parseIfMatch(ifMatch));
  }

  @Post('children/:id/expert-witnesses')
  @RequirePermission('icwa.record.use', 'use')
  witness(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.court.addWitness(a, id, parseBody(WitnessBody, b));
  }

  @Put('expert-witnesses/:id/testimony')
  @RequirePermission('icwa.record.use', 'use')
  testimony(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.court.testimony(a, id, parseBody(TestimonyBody, b), parseIfMatch(ifMatch));
  }

  @Post('children/:id/consents')
  @RequirePermission('icwa.record.use', 'use')
  consent(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.court.recordConsent(a, id, parseBody(ConsentBody, b));
  }

  @Put('consents/:id/decree')
  @RequirePermission('icwa.record.use', 'use')
  decree(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.court.decree(a, id, parseBody(DecreeBody, b).finalDecreeOn, parseIfMatch(ifMatch));
  }

  @Put('consents/:id/withdrawal')
  @RequirePermission('icwa.record.use', 'use')
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.court.withdraw(a, id, parseBody(WithdrawBody, b), parseIfMatch(ifMatch));
  }
}
