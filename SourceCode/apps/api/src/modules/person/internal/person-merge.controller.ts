import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { PersonMergeService } from './person-merge.service.js';
import { PersonMergeViews } from './person-merge-views.js';

const MergeBody = z.object({
  survivorId: z.string().uuid(),
  mergedId: z.string().uuid(),
  reason: z.string().trim().min(1, 'Say why these are the same person').max(1000),
});
const RequestBody = MergeBody.extend({ supervisorId: z.string().uuid().optional() });
const UnmergeBody = z.object({
  reason: z.string().trim().min(1, 'Say why the merge is being undone').max(1000),
});

/**
 * Increment 158 (F5): person merge and unmerge. A caseworker requests (person.person.use); a
 * supervisor or administrator merges and unmerges directly (person.person.merge) or approves a
 * request in the approval inbox.
 */
@Controller('persons')
export class PersonMergeController {
  constructor(
    private readonly merges: PersonMergeService,
    private readonly views: PersonMergeViews,
  ) {}

  @Post('merge-requests')
  @RequirePermission('person.person.use', 'use')
  request(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.merges.request(actor, parseBody(RequestBody, body));
  }

  @Post('merges')
  @RequirePermission('person.person.merge', 'use')
  merge(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.merges.merge(actor, parseBody(MergeBody, body));
  }

  @Post('merges/:id/unmerge')
  @RequirePermission('person.person.merge', 'use')
  unmerge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() actor: ActorContext,
  ) {
    const expected = parseIfMatch(ifMatch);
    return this.merges.unmerge(actor, id, parseBody(UnmergeBody, body).reason, expected);
  }

  @Get(':id/merges')
  @RequirePermission('person.person.read', 'read')
  history(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.views.history(actor, id);
  }

  @Get(':id/duplicates')
  @RequirePermission('person.person.read', 'read')
  duplicates(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.views.duplicates(actor, id);
  }
}
