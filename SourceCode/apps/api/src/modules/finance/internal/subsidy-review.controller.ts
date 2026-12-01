import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SubsidyAnnualReviews } from './subsidy-reviews.js';
import { SubsidyReviewView } from './subsidy-review-view.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const signature = z
  .object({
    method: z.enum(['drawn', 'typed']),
    dataUrl: z.string().max(400_000).optional(),
    typedName: z.string().max(200).optional(),
  })
  .nullable();
const ReviewBody = z.object({
  reviewOn: isoDate,
  answers: z.record(z.string().max(80), z.union([z.string().max(200), z.null()])).optional(),
  completed: z.boolean().optional(),
  signer1SignedOn: isoDate.nullable().optional(),
  signer2SignedOn: isoDate.nullable().optional(),
  directorSignedOn: isoDate.nullable().optional(),
  signatures: z
    .object({ signer1: signature.optional(), signer2: signature.optional(), director: signature.optional() })
    .optional(),
});
const ForCaseQuery = z.object({
  childPersonId: z.string().uuid(),
  program: z.enum(['guardianship', 'adoption']),
});

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41, ADP4-38): the annual reviews of guardianship and adoption
 * subsidy agreements. The supervisor decides through the approval inbox (or the review step, which
 * uses the same decision endpoint).
 */
@Controller('finance')
export class SubsidyReviewController {
  constructor(
    private readonly reviews: SubsidyAnnualReviews,
    private readonly view: SubsidyReviewView,
  ) {}

  @Get('cases/:caseId/subsidy-reviews')
  @RequirePermission('finance.agreement.read', 'read')
  forCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Query() q: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { childPersonId, program } = parseBody(ForCaseQuery, q);
    return this.view.forCase(a, caseId, childPersonId, program, capabilitiesOf(p.permissions));
  }

  @Get('subsidy-reviews/:id')
  @RequirePermission('finance.agreement.read', 'read')
  locate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.view.locate(a, id, capabilitiesOf(p.permissions));
  }

  @Post('subsidy-agreements/:agreementId/reviews')
  @RequirePermission('finance.agreement.use', 'use')
  create(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.reviews.create(a, agreementId, parseBody(ReviewBody, b), capabilitiesOf(p.permissions));
  }

  @Put('subsidy-reviews/:id')
  @RequirePermission('finance.agreement.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.reviews.update(
      a,
      id,
      parseBody(ReviewBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('subsidy-reviews/:id/transitions/submit')
  @RequirePermission('finance.agreement.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.reviews.submit(a, id, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }
}
