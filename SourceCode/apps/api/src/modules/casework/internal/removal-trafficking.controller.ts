import { Body, Controller, Headers, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { RemovalTrafficking } from './removal-trafficking.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const answer = z.enum(['yes', 'no']).nullable();
const TraffickingBody = z.object({
  before: answer,
  beforeReportedOn: date.nullable().optional(),
  inCare: answer,
  inCareReportDates: z.array(date).max(50).optional(),
});

/** Sex trafficking facts of a removal (AFCARS 1355.44(d)(5)–(d)(6); increment 34). */
@Controller('casework')
export class RemovalTraffickingController {
  constructor(private readonly trafficking: RemovalTrafficking) {}

  @Put('removals/:removalId/trafficking')
  @RequirePermission('casework.case.use', 'use')
  save(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    // Increment 132 (F4 phase 1): an optional If-Match with the removal's version.
    return this.trafficking.save(
      a,
      removalId,
      parseBody(TraffickingBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }
}
