import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { QaResultsService } from './qa-results.service.js';
import { QaReviewService } from './qa-review.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const CycleBody = z.object({
  name: z.string().trim().min(3).max(200),
  sampleSize: z.number().int().min(1).max(1000),
  // Increment 163: the period under review; a case open at some time in it.
  periodFrom: isoDate.optional(),
  periodTo: isoDate.optional(),
  criteria: z.object({
    caseTypes: z.array(code).max(20),
    status: z.enum(['open', 'any', 'closed']),
    openedFrom: isoDate.optional(),
    openedTo: isoDate.optional(),
    // Increment 163: program areas, teams and counties.
    programAreas: z.array(code).max(20).optional(),
    orgUnitIds: z.array(z.string().uuid()).max(50).optional(),
    counties: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
    // Increment 63 (Q52-1): a fixed number of cases per group.
    strata: z
      .object({
        by: z.enum(['program-area', 'case-type', 'county', 'team']),
        perGroup: z.number().int().min(1).max(1000),
      })
      .optional(),
  }),
});
const CloseBody = z.object({ note: z.string().trim().min(5).max(4000) });

/** QA case review cycles (increments 52, 163): the QA lead's routes and the cycle's results. */
@Controller('reporting/qa')
export class QaReviewController {
  constructor(
    private readonly qa: QaReviewService,
    private readonly results: QaResultsService,
  ) {}

  @Get('cycles')
  @RequirePermission('reporting.qa-review.read', 'read')
  cycles(@CurrentActor() a: ActorContext) {
    return this.qa.cycles(a);
  }

  @Post('cycles')
  @RequirePermission('reporting.qa-review.manage', 'use')
  create(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.qa.create(a, parseBody(CycleBody, b));
  }

  @Get('cycles/:id')
  @RequirePermission('reporting.qa-review.read', 'read')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.qa.detail(a, id);
  }

  @Post('cycles/:id/sample')
  @RequirePermission('reporting.qa-review.manage', 'use')
  sample(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.qa.sample(a, id, capabilitiesOf(p.permissions));
  }

  @Post('cycles/:id/close')
  @RequirePermission('reporting.qa-review.manage', 'use')
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.qa.close(a, id, parseBody(CloseBody, b).note, capabilitiesOf(p.permissions));
  }

  @Get('cycles/:id/log')
  @RequirePermission('reporting.qa-review.read', 'read')
  log(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.results.log(a, id);
  }

  /** Increment 163: approved reviews counted per item and per outcome. */
  @Get('cycles/:id/results')
  @RequirePermission('reporting.qa-review.read', 'read')
  cycleResults(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.results.results(a, id);
  }
}
