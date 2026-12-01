import { Body, Controller, Headers, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { CaseCounty } from './case-county.js';

const CountyBody = z.object({ county: z.string().trim().min(2).max(80) });

/** The supervisor records a case's own county (increment 75, Q63-1). */
@Controller('casework')
export class CaseCountyController {
  constructor(private readonly counties: CaseCounty) {}

  @Put('cases/:id/county')
  @RequirePermission('casework.case.assign', 'use')
  set(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const county = parseBody(CountyBody, b).county;
    return this.counties.set(a, id, county, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }
}
