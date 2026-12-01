import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { INTERFACE_PERMISSIONS } from '../interfaces.api.js';
import { AdapterConfigService } from './adapter-config.service.js';
import { ExchangeLogService } from './exchange-log.service.js';
import { InboundIntakeService } from './inbound-intake.service.js';

const ADAPTER_ID = z.string().regex(/^[a-z][a-z0-9-]{1,40}$/);
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ConfigBody = z.object({
  enabled: z.boolean(),
  trigger: z.enum(['event', 'schedule']),
  everyMinutes: z.number().int().min(5).max(1440).nullable(),
  mappingVersion: z.number().int().min(1),
  transport: z.string().trim().min(1).max(20),
  endpointName: z.string().trim().min(1).max(41),
  settings: z.record(z.string(), z.union([z.string().max(300), z.number(), z.boolean(), z.null()])),
});
const LogQuery = z.object({
  adapterId: ADAPTER_ID.optional(),
  status: z
    .enum(['pending', 'sending', 'retrying', 'delivered', 'dead-lettered', 'rejected', 'handed-off'])
    .optional(),
  direction: z.enum(['outbound', 'inbound']).optional(),
  from: DATE.optional(),
  to: DATE.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const ReplayBody = z.object({ reason: z.string().trim().min(1).max(500) });
const InboundBody = z.object({
  /** The partner's own message reference: the idempotency key. */
  reference: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._:-]{1,100}$/),
  body: z.unknown(),
});

/**
 * The interface and integration monitor (increment 166; model2 `admin-interface-monitor`;
 * engineering-standard §6.7): the adapters with their health, the agency's configuration, the
 * exchange log with filters, replay of a dead-lettered message, and inbound intake.
 */
@Controller('interfaces')
export class InterfacesController {
  constructor(
    private readonly configs: AdapterConfigService,
    private readonly log: ExchangeLogService,
    private readonly intake: InboundIntakeService,
  ) {}

  @Get('adapters')
  @RequirePermission(INTERFACE_PERMISSIONS.read, 'read')
  adapters(@CurrentActor() a: ActorContext) {
    return this.configs.list(a);
  }

  /** Creates or changes the agency's configuration (If-Match: its version, 0 for a new one). */
  @Put('adapters/:adapterId/config')
  @RequirePermission(INTERFACE_PERMISSIONS.manage, 'use')
  configure(
    @Param('adapterId') adapterId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
  ) {
    const expected = parseIfMatch(ifMatch);
    return this.configs.save(a, parseBody(ADAPTER_ID, adapterId), parseBody(ConfigBody, b), expected);
  }

  @Get('messages')
  @RequirePermission(INTERFACE_PERMISSIONS.read, 'read')
  messages(@Query() q: unknown, @CurrentActor() a: ActorContext) {
    return this.log.list(a, parseBody(LogQuery, q));
  }

  @Get('messages/:id')
  @RequirePermission(INTERFACE_PERMISSIONS.read, 'read')
  message(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.log.detail(a, id);
  }

  @Post('messages/:id/replay')
  @RequirePermission(INTERFACE_PERMISSIONS.replay, 'use')
  replay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
  ) {
    const expected = parseIfMatch(ifMatch);
    return this.log.replay(a, id, expected, parseBody(ReplayBody, b).reason);
  }

  /** A partner's inbound message for an enabled inbound adapter (service identity only). */
  @Post('inbound/:adapterId')
  @RequirePermission(INTERFACE_PERMISSIONS.inbound, 'use')
  inbound(@Param('adapterId') adapterId: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    const input = parseBody(InboundBody, b);
    return this.intake.submit(a, parseBody(ADAPTER_ID, adapterId), input.reference, input.body);
  }
}
