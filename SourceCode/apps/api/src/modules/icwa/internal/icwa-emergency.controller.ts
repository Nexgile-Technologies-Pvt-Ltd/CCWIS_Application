import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { IcwaAccess } from './icwa-access.js';
import { IcwaCompliance } from './icwa-compliance.service.js';
import { IcwaEmergency } from './icwa-emergency.service.js';
import { IcwaTransferReviews } from './icwa-transfer-reviews.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const text = (max: number) => z.string().trim().max(max).optional();
const OpenBody = z.object({
  caseId: z.string().uuid(),
  removedAt: z.string().datetime({ offset: true }),
  imminentHarm: z.string().trim().min(5).max(4000),
  tribeContactEfforts: text(2000),
});
const HearingBody = z.object({ heldOn: isoDate, hearingId: z.string().uuid().optional() });
const ExtendBody = z.object({
  findingsOn: isoDate,
  extendedTo: isoDate,
  stillNecessary: z.boolean(),
  transferNotPossible: z.boolean(),
  proceedingNotPossible: z.boolean(),
  note: text(2000),
});
const EndBody = z.object({ endedOn: isoDate, endReason: z.string().trim().min(1).max(64) });
const OrderBody = z.object({ orderedOn: isoDate });
const ReviewBody = z.object({ heldOn: isoDate, hearingId: z.string().uuid().optional(), note: text(2000) });

/**
 * Increment 179 (MIFPA): emergency proceedings (Minn. Stat. 260.758), reviews while a transfer to
 * tribal court is pending (Minn. R. Juv. Prot. P. 31.01 subd. 7) and the compliance summary.
 */
@Controller('icwa')
export class IcwaEmergencyController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    private readonly emergency: IcwaEmergency,
    private readonly reviews: IcwaTransferReviews,
    private readonly compliance: IcwaCompliance,
  ) {}

  @Get('children/:id/compliance')
  @RequirePermission('icwa.record.read', 'read')
  summary(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.access.assertRead(tx, id, capabilitiesOf(p.permissions), p.permissions);
      return this.compliance.summary(tx, id);
    });
  }

  /** Emergency proceedings and transfer-pending reviews of the child. */
  @Get('children/:id/emergency')
  @RequirePermission('icwa.record.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.access.assertRead(tx, id, capabilitiesOf(p.permissions), p.permissions);
      return {
        proceedings: await this.emergency.list(tx, id),
        transferReviews: await this.reviews.list(tx, id),
      };
    });
  }

  @Post('children/:id/emergency')
  @RequirePermission('icwa.record.use', 'use')
  open(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.emergency.open(a, id, parseBody(OpenBody, b));
  }

  @Put('emergency/:id/hearing')
  @RequirePermission('icwa.record.use', 'use')
  hearing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.emergency.hearing(a, id, parseBody(HearingBody, b), parseIfMatch(ifMatch));
  }

  @Put('emergency/:id/extension')
  @RequirePermission('icwa.record.use', 'use')
  extend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.emergency.extend(a, id, parseBody(ExtendBody, b), parseIfMatch(ifMatch));
  }

  @Put('emergency/:id/end')
  @RequirePermission('icwa.record.use', 'use')
  end(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.emergency.end(a, id, parseBody(EndBody, b), parseIfMatch(ifMatch));
  }

  @Post('transfers/:id/order')
  @RequirePermission('icwa.record.use', 'use')
  order(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.reviews.order(a, id, parseBody(OrderBody, b).orderedOn);
  }

  @Put('transfer-reviews/:id')
  @RequirePermission('icwa.record.use', 'use')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.reviews.hold(a, id, parseBody(ReviewBody, b), parseIfMatch(ifMatch));
  }
}
