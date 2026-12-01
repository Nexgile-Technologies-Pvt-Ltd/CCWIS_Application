import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ExpungementService } from './expungement.service.js';

const RetentionBody = z.object({ note: z.string().trim().min(5).max(4000) });

/** Retention review and expungement when the retention period has ended (CPS appeal and expungement). */
@Controller('investigation')
export class ExpungementController {
  constructor(private readonly expungement: ExpungementService) {}

  @Get('expungement-review')
  @RequirePermission('appeal.case.use', 'use')
  review(@CurrentActor() a: ActorContext) {
    return this.expungement.review(a);
  }

  @Post('cases/:id/transitions/expunge-retention')
  @RequirePermission('appeal.case.use', 'use')
  expunge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.expungement.expungeForRetention(
      a,
      id,
      parseBody(RetentionBody, b).note,
      capabilitiesOf(p.permissions),
    );
  }
}
