import { Body, Controller, Headers, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { AllegationAppealService } from './allegation-appeal.service.js';

const code = z.string().trim().min(1).max(100);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const AnswersBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});
const FinalizeBody = z.object({
  finalFinding: code,
  finalizedOn: isoDate,
  comment: z.string().trim().max(4000).optional(),
  approve: z.boolean().default(false),
});
const ExpungeBody = z.object({
  action: code.nullish(),
  doNotExpunge: z.boolean().default(false),
  manualExpungementComplete: z.boolean().default(false),
  lawEnforcementResult: z.string().trim().max(8000).optional(),
  narrative: z.string().trim().max(8000).optional(),
});

/**
 * Increment 172: the appeal of one allegation (CJAMS Investigation Findings "Appeal | Finalize" and
 * EXPUNGEMENT). Every change carries the case version (If-Match).
 */
@Controller('investigation/cases/:id/appeals/:allegationId')
export class AllegationAppealController {
  constructor(private readonly appeals: AllegationAppealService) {}

  @Put('stages/:stage')
  @RequirePermission('appeal.case.use', 'use')
  stage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @Param('stage') stage: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { answers } = parseBody(AnswersBody, b);
    const caps = capabilitiesOf(p.permissions);
    return this.appeals.saveStage(
      a,
      id,
      allegationId,
      parseBody(code, stage),
      answers,
      caps,
      parseIfMatch(ifMatch),
    );
  }

  @Put('finalize')
  @RequirePermission('appeal.case.use', 'use')
  finalize(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const caps = capabilitiesOf(p.permissions);
    return this.appeals.finalize(
      a,
      id,
      allegationId,
      parseBody(FinalizeBody, b),
      caps,
      parseIfMatch(ifMatch),
    );
  }

  @Put('expungement')
  @RequirePermission('appeal.case.use', 'use')
  expunge(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const caps = capabilitiesOf(p.permissions);
    return this.appeals.expunge(a, id, allegationId, parseBody(ExpungeBody, b), caps, parseIfMatch(ifMatch));
  }
}
