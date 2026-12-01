import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { FormResponse } from '@ccwis/engine-forms';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { QaResultsService } from './qa-results.service.js';
import { QaReviewWorkService } from './qa-review-work.service.js';

const Answers = z.record(z.string(), z.unknown());
const AssignBody = z.object({ reviewerId: z.string().uuid() });
const SaveBody = z.object({ answers: Answers });
const SubmitBody = z.object({ answers: Answers, outcome: z.string().regex(/^[a-z][a-z0-9-]*$/) });
const DecideBody = z.object({
  decision: z.enum(['approve', 'return']),
  note: z.string().trim().max(4000).optional(),
});

/**
 * One sampled case's review (increment 163): assignment, drafts, submission and the QA supervisor's
 * decision. Every change names the review version it was based on (If-Match).
 */
@Controller('reporting/qa')
export class QaReviewWorkController {
  constructor(
    private readonly work: QaReviewWorkService,
    private readonly results: QaResultsService,
  ) {}

  @Get('reviewers')
  @RequirePermission('reporting.qa-review.manage', 'use')
  reviewers(@CurrentActor() a: ActorContext) {
    return this.work.reviewers(a);
  }

  @Get('reviews/mine')
  @RequirePermission('reporting.qa-review.use', 'use')
  mine(@CurrentActor() a: ActorContext) {
    return this.work.mine(a);
  }

  @Get('reviews/:id')
  @RequirePermission('reporting.qa-review.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.work.view(a, id, capabilitiesOf(p.permissions));
  }

  @Post('reviews/:id/assign')
  @RequirePermission('reporting.qa-review.manage', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const body = parseBody(AssignBody, b);
    return this.work.assign(a, id, body.reviewerId, parseIfMatch(ifMatch), capabilitiesOf(p.permissions));
  }

  @Put('reviews/:id')
  @RequirePermission('reporting.qa-review.use', 'use')
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    const version = parseIfMatch(ifMatch);
    return this.work.save(a, id, parseBody(SaveBody, b).answers as FormResponse, version);
  }

  @Post('reviews/:id/submit')
  @RequirePermission('reporting.qa-review.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const version = parseIfMatch(ifMatch);
    const body = parseBody(SubmitBody, b);
    return this.work.submit(
      a,
      id,
      { answers: body.answers as FormResponse, outcome: body.outcome },
      version,
      capabilitiesOf(p.permissions),
    );
  }

  @Post('reviews/:id/decision')
  @RequirePermission('reporting.qa-review.manage', 'use')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const version = parseIfMatch(ifMatch);
    return this.work.decide(a, id, parseBody(DecideBody, b), version, capabilitiesOf(p.permissions));
  }

  /** The finished reviews of a case, for the case's worker and supervisor (agency setting). */
  @Get('cases/:caseId/reviews')
  @RequirePermission('casework.case.read', 'read')
  caseReviews(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.results.caseReviews(a, caseId, capabilitiesOf(p.permissions));
  }
}
