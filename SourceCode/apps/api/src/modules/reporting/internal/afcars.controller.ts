import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { AfcarsService } from './afcars.service.js';
import { AfcarsFileService } from './afcars-file.service.js';
import { AfcarsRetiredCodes } from './afcars-retired-codes.js';

const GenerateBody = z.object({ periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** AFCARS out-of-home care files (increment 31): generate, review the errors, send for approval. */
@Controller('reporting/afcars')
export class AfcarsController {
  constructor(
    private readonly afcars: AfcarsService,
    private readonly files: AfcarsFileService,
    private readonly retired: AfcarsRetiredCodes,
  ) {}

  /** Q55-1 (increment 66): removals still on a retired removal reason, for the data lead. */
  @Get('retired-reasons')
  @RequirePermission('reporting.afcars.use', 'use')
  retiredReasons(@CurrentActor() a: ActorContext) {
    return this.retired.removals(a);
  }

  /** The file in the Children's Bureau XML format (increment 57). */
  @Get('runs/:id/xml')
  @RequirePermission('reporting.afcars.use', 'use')
  xml(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.files.xml(a, id);
  }

  /** The child behind an encrypted record number: authorised staff only, audited (increment 57). */
  @Get('record-numbers/:number')
  @RequirePermission('reporting.afcars.reveal', 'use')
  reveal(@Param('number') number: string, @CurrentActor() a: ActorContext) {
    return this.files.reveal(a, number);
  }

  @Get('runs')
  @RequirePermission('reporting.afcars.read', 'read')
  list(@CurrentActor() a: ActorContext) {
    return this.afcars.list(a);
  }

  @Post('runs')
  @RequirePermission('reporting.afcars.use', 'use')
  generate(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.afcars.generate(a, parseBody(GenerateBody, b).periodStart);
  }

  @Get('runs/:id')
  @RequirePermission('reporting.afcars.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.afcars.view(a, id, capabilitiesOf(p.permissions));
  }

  @Post('runs/:id/transitions/submit')
  @RequirePermission('reporting.afcars.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.afcars.submit(a, id, capabilitiesOf(p.permissions));
  }
}
