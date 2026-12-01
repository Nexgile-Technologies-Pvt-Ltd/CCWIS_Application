import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { WORKLOAD_READ } from '../workflow.api.js';
import { WorkloadService } from './workload.service.js';

const UnitQuery = z.string().uuid().optional();

/** Increment 165: the supervisor workload view and its drill-down (read only). */
@Controller('work/workload')
export class WorkloadController {
  constructor(private readonly workload: WorkloadService) {}

  @Get()
  @RequirePermission(WORKLOAD_READ, 'read')
  team(@Query('unit') unit: string | undefined, @CurrentActor() actor: ActorContext) {
    return this.workload.team(actor, parseBody(UnitQuery, unit || undefined));
  }

  @Get(':userId')
  @RequirePermission(WORKLOAD_READ, 'read')
  worker(@Param('userId', ParseUUIDPipe) userId: string, @CurrentActor() actor: ActorContext) {
    return this.workload.worker(actor, userId);
  }
}
