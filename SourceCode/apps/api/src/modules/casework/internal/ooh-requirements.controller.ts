import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { OohSummary } from './ooh-summary.js';

const ChildQuery = z.object({ childId: z.string().uuid().optional() });

/** Every permission the viewer holds at any level (a source's read permission is a read grant). */
const held = (p: Principal) => new Set([...(p.permissions ?? new Map()).keys()]);

/**
 * Increment 233: the out-of-home requirements of a service case (OOH-2, 3, 4) and the right-rail
 * summary (checklists, KPIs, timeline, next steps). Read-only; computed on read.
 */
@Controller('casework')
export class OohRequirementsController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly ooh: OohSummary,
  ) {}

  @Get('cases/:id/out-of-home/requirements')
  @RequirePermission('casework.case.read', 'read')
  requirements(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { childId } = parseBody(ChildQuery, query);
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, capabilitiesOf(p.permissions));
      return this.ooh.requirements(tx, id, held(p), childId);
    });
  }

  @Get('cases/:id/out-of-home/summary')
  @RequirePermission('casework.case.read', 'read')
  summary(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, capabilitiesOf(p.permissions));
      return this.ooh.summary(tx, id, held(p));
    });
  }
}
