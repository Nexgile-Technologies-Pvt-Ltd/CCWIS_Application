import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { IcwaAccess } from './icwa-access.js';
import { IcwaTransfers } from './icwa-transfers.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const note = z.string().trim().max(2000).optional();
const RequestBody = z.object({
  caseId: z.string().uuid(),
  tribe: code,
  requestedBy: code,
  requestedOn: isoDate,
  requestMethod: code.optional(),
  note,
});
const FindingsBody = z.object({
  findingsOn: isoDate,
  hearingId: z.string().uuid().optional(),
  goodCauseToDeny: z.boolean(),
  goodCauseReason: code.optional(),
  note,
  objectedBy: z.string().trim().max(200).optional(),
  objection: note,
});
const OutcomeBody = z.object({ outcome: code, outcomeOn: isoDate, note });

/** Transfers of jurisdiction to tribal court (increment 22). */
@Controller('icwa')
export class IcwaTransferController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly transfers: IcwaTransfers,
    private readonly access: IcwaAccess,
  ) {}

  @Get('children/:id/transfers')
  @RequirePermission('icwa.record.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.access.assertRead(tx, id, capabilitiesOf(p.permissions), p.permissions);
      return this.transfers.list(tx, id);
    });
  }

  @Post('children/:id/transfers')
  @RequirePermission('icwa.record.use', 'use')
  request(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.transfers.request(a, id, parseBody(RequestBody, b));
  }

  @Put('transfers/:id/findings')
  @RequirePermission('icwa.record.use', 'use')
  findings(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.transfers.findings(a, id, parseBody(FindingsBody, b), parseIfMatch(ifMatch));
  }

  @Post('transfers/:id/outcome')
  @RequirePermission('icwa.record.use', 'use')
  outcome(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.transfers.decide(a, id, parseBody(OutcomeBody, b));
  }
}
