import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { ProgramService } from './program.service.js';

const ChangeBody = z.object({
  subProgramArea: z.string().regex(/^[a-z][a-z0-9-]*$/),
  reason: z.string().trim().min(3).max(2000),
});

/** The case's sub-program and changing it (increment 19). */
@Controller('casework/cases/:id/program')
export class ProgramController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly programs: ProgramService,
  ) {}

  @Get()
  @RequirePermission('casework.case.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const row = await loadCase(tx, id);
      await assertCanRead(tx, row, a, capabilitiesOf(p.permissions));
      return this.programs.view(tx, row);
    });
  }

  @Post()
  @RequirePermission('casework.case.use', 'use')
  change(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const body = parseBody(ChangeBody, b);
    return this.programs.change(a, id, body.subProgramArea, body.reason, capabilitiesOf(p.permissions));
  }
}
