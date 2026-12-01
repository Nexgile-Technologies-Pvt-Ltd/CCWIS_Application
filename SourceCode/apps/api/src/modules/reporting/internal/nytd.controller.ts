import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { NytdService } from './nytd.service.js';

const GenerateBody = z.object({ periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** NYTD files (45 CFR 1356.80–1356.86; increment 159): generate, review the errors, send for approval. */
@Controller('reporting/nytd')
export class NytdController {
  constructor(private readonly nytd: NytdService) {}

  @Get('runs')
  @RequirePermission('reporting.nytd.read', 'read')
  list(@CurrentActor() a: ActorContext) {
    return this.nytd.list(a);
  }

  @Post('runs')
  @RequirePermission('reporting.nytd.use', 'use')
  generate(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.nytd.generate(a, parseBody(GenerateBody, b).periodStart);
  }

  @Get('runs/:id')
  @RequirePermission('reporting.nytd.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.nytd.view(a, id, capabilitiesOf(p.permissions));
  }

  /** The file as XML, structured from the 1356.83(g) element list (validate against ACF's XSD). */
  @Get('runs/:id/xml')
  @RequirePermission('reporting.nytd.use', 'use')
  xml(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.nytd.xml(a, id);
  }

  @Post('runs/:id/transitions/submit')
  @RequirePermission('reporting.nytd.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.nytd.submit(a, id, capabilitiesOf(p.permissions));
  }
}
