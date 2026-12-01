import { NotFoundError } from '@ccwis/contracts';
import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { InboxService } from './inbox.service.js';

/** Every signed-in user has an inbox; the service limits each call to the user's own rows. */
const OWN = 'platform.session.read';

const ListQuery = z.object({
  state: z.enum(['unread', 'read', 'all']).default('all'),
  source: z.enum(['system', 'external']).optional(),
  recordId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const Selection = z.object({ ids: z.union([z.array(z.string().uuid()).min(1).max(200), z.literal('all')]) });
const HHMM = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .nullable();
const Preferences = z.object({
  types: z.record(
    z.string().regex(/^[a-z0-9-]+$/),
    z.object({ inApp: z.boolean(), email: z.enum(['off', 'immediate', 'daily']) }),
  ),
  quietStart: HHMM,
  quietEnd: HHMM,
});

/**
 * Increment 162 (BR-NOTIF-001; CJAMS Notifications inbox): the signed-in user's notifications —
 * list with read/unread and source filters and paging, the unread count for the bell, open (marks
 * read and returns the record link), mark read or unread, dismiss (single or bulk), and the user's
 * notification preferences.
 */
@Controller('notifications')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  @RequirePermission(OWN, 'read')
  list(@Query() query: unknown, @CurrentActor() actor: ActorContext) {
    return this.inbox.list(actor, parseBody(ListQuery, query));
  }

  @Get('unread-count')
  @RequirePermission(OWN, 'read')
  unread(@CurrentActor() actor: ActorContext) {
    return this.inbox.unread(actor);
  }

  @Get('preferences')
  @RequirePermission(OWN, 'read')
  preferences(@CurrentActor() actor: ActorContext) {
    return this.inbox.preferences(actor);
  }

  @Put('preferences')
  @RequirePermission(OWN, 'read')
  savePreferences(
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    const expected = parseIfMatch(ifMatch);
    return this.inbox.savePreferences(actor, parseBody(Preferences, body), expected);
  }

  @Post('read')
  @RequirePermission(OWN, 'read')
  markRead(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.inbox.change(actor, parseBody(Selection, body).ids, 'read');
  }

  @Post('unread')
  @RequirePermission(OWN, 'read')
  markUnread(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.inbox.change(actor, parseBody(Selection, body).ids, 'unread');
  }

  @Post('dismiss')
  @RequirePermission(OWN, 'read')
  dismiss(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.inbox.change(actor, parseBody(Selection, body).ids, 'dismiss');
  }

  @Post(':id/open')
  @RequirePermission(OWN, 'read')
  async open(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    const opened = await this.inbox.open(actor, id);
    if (!opened) throw new NotFoundError('Notification not found');
    return opened;
  }
}
