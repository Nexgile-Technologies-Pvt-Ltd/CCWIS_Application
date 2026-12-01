import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SubsidyWorkspace } from './subsidy-workspace.js';

const WorkspaceQuery = z.object({ days: z.coerce.number().int().min(1).max(366).optional() });
const ChildQuery = z.object({ childPersonId: z.string().uuid() });

/**
 * Increment 284 (GAP2-2, GAP4-23, ADP4-35, ADP4-38): the Workspace's "Adoption and guardianship
 * notices" (the user's own cases as family worker) and the adoption case rail's pending approvals.
 */
@Controller('finance')
export class SubsidyWorkspaceController {
  constructor(private readonly workspace: SubsidyWorkspace) {}

  @Get('subsidy-notices')
  @RequirePermission('finance.agreement.read', 'read')
  notices(@Query() q: unknown, @CurrentActor() a: ActorContext) {
    return this.workspace.view(a, parseBody(WorkspaceQuery, q).days);
  }

  /** The adoption case's rail: the child's subsidy records waiting for the supervisor. */
  @Get('cases/:caseId/subsidy-pending')
  @RequirePermission('finance.agreement.read', 'read')
  pending(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Query() q: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { childPersonId } = parseBody(ChildQuery, q);
    return this.workspace.pending(a, caseId, childPersonId, capabilitiesOf(p.permissions));
  }
}
