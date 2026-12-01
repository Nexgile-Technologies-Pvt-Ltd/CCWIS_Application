import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { MaintenanceAdjustments } from './maintenance-adjustments.js';

const AdjustmentBody = z.object({
  direction: z.enum(['supplement', 'recovery']),
  amountCents: z.number().int().positive().max(100_000_000),
  reason: z.string().regex(/^[a-z][a-z0-9-]*$/),
  note: z.string().trim().min(10).max(2000),
});

/**
 * Adjustments to approved maintenance (board) payments (increment 59, Q48-2). The paid list moved to
 * `PayablesController` in increment 186 (same route).
 */
@Controller('finance')
export class MaintenanceAdjustmentController {
  constructor(private readonly adjustments: MaintenanceAdjustments) {}

  @Post('maintenance-payments/:id/adjustments')
  @RequirePermission('finance.payment.use', 'use')
  adjust(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.adjustments.enter(a, id, parseBody(AdjustmentBody, b));
  }
}
