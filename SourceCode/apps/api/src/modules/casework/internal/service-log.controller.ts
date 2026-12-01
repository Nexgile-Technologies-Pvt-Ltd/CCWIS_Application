import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ServiceLogService } from './service-log.js';
import { LogBody, ProviderQuery } from './service-log.rules.js';

/** The service log (increment 93; moved here and widened to B13 in increment 237). */
@Controller('casework')
export class ServiceLogController {
  constructor(private readonly logs: ServiceLogService) {}

  @Get('cases/:id/service-logs')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.logs.list(a, id, capabilitiesOf(p.permissions));
  }

  @Get('cases/:id/service-providers')
  @RequirePermission('casework.case.read', 'read')
  providers(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.logs.searchProviders(a, id, parseBody(ProviderQuery, q), capabilitiesOf(p.permissions));
  }

  @Post('cases/:id/service-logs')
  @RequirePermission('casework.case.use', 'use')
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.logs.add(a, id, parseBody(LogBody, b), capabilitiesOf(p.permissions));
  }

  @Put('cases/:id/service-logs/:logId')
  @RequirePermission('casework.case.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('logId', ParseUUIDPipe) logId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.logs.update(
      a,
      id,
      logId,
      parseBody(LogBody.partial(), b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }
}
