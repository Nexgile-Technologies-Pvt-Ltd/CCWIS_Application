import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ApprovalService } from './approval.service.js';

/** A subject type as approvals store it, e.g. `casework.placement`. */
const SubjectType = z
  .string()
  .max(80)
  .regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/);

/**
 * Increment 231 (OOH-D-32): the approval trail of one record, for the supervisor's review and the
 * record's rows (placements, living arrangements). The route asks only for the work queue read every
 * staff role holds; the subject's own module decides who reads the trail (`canReadSubject` on its
 * approval handler), from the session identity.
 */
@Controller('approvals')
export class ApprovalTrailController {
  constructor(private readonly approvals: ApprovalService) {}

  @Get('subjects/:subjectType/:subjectId/trail')
  @RequirePermission('workflow.queue.read', 'read')
  trail(
    @Param('subjectType') subjectType: string,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.approvals.trail(actor, parseBody(SubjectType, subjectType), subjectId, p.permissions);
  }
}
