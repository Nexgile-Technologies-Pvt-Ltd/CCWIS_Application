import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { IcwaAccess } from './icwa-access.js';
import { IcwaDisclosures } from './icwa-disclosures.service.js';
import { IcwaEarlyNotices } from './icwa-early-notices.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const RequestBody = z.object({
  caseId: z.string().uuid(),
  tribe: code,
  kind: code,
  contents: z.array(code).min(1).max(20),
  requestedOn: isoDate,
  note: z.string().trim().max(2000).optional(),
});
const ReleaseBody = z.object({
  method: code,
  disclosedOn: isoDate,
  documentIds: z.array(z.string().uuid()).max(50).optional(),
  dataAgreementRef: z.string().trim().max(200).optional(),
});

const instant = z.string().datetime({ offset: true });
const NoticeOpenBody = z.object({
  caseId: z.string().uuid(),
  event: code,
  eventAt: instant,
  note: z.string().trim().max(2000).optional(),
});
const NoticeRecordBody = z.object({
  phoneAt: instant.optional(),
  phoneContact: z.string().trim().max(200).optional(),
  writtenAt: instant.optional(),
  writtenMethod: code.optional(),
});

/** Records shared with a child's tribe (increment 79; Minn. Stat. 260.771 subd. 2d; 25 CFR 23.141, 23.119). */
@Controller('icwa')
export class IcwaRecordsController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly disclosures: IcwaDisclosures,
    private readonly notices: IcwaEarlyNotices,
    private readonly access: IcwaAccess,
  ) {}

  /** MIFPA early notices to tribes (increment 80). */
  @Get('children/:id/early-notices')
  @RequirePermission('icwa.record.read', 'read')
  earlyNotices(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.access.assertRead(tx, id, capabilitiesOf(p.permissions), p.permissions);
      return this.notices.list(tx, id);
    });
  }

  @Post('children/:id/early-notices')
  @RequirePermission('icwa.record.use', 'use')
  openNotice(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.notices.open(a, id, parseBody(NoticeOpenBody, b));
  }

  @Put('early-notices/:id')
  @RequirePermission('icwa.record.use', 'use')
  recordNotice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.notices.record(a, id, parseBody(NoticeRecordBody, b), parseIfMatch(ifMatch));
  }

  @Get('children/:id/disclosures')
  @RequirePermission('icwa.record.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.access.assertRead(tx, id, capabilitiesOf(p.permissions), p.permissions);
      return this.disclosures.list(tx, id);
    });
  }

  @Post('children/:id/disclosures')
  @RequirePermission('icwa.record.use', 'use')
  request(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.disclosures.request(a, id, parseBody(RequestBody, b));
  }

  @Post('disclosures/:id/submit')
  @RequirePermission('icwa.record.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.disclosures.submit(a, id, capabilitiesOf(p.permissions));
  }

  @Post('disclosures/:id/release')
  @RequirePermission('icwa.record.use', 'use')
  release(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.disclosures.release(a, id, parseBody(ReleaseBody, b), capabilitiesOf(p.permissions));
  }
}
