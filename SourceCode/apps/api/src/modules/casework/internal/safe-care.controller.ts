import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { FormAnswers } from '../../../common/form-answers.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { SafeCareService } from './safe-care.service.js';

// Increment 174: the CJAMS Plan of Safe Care has grids (team, family members, consent).
const answers = FormAnswers;
const StartBody = z.object({ childPersonId: z.string().uuid() });
const FormBody = z.object({ answers });
const SubmitBody = z.object({ supervisorId: z.string().uuid().optional() });

/**
 * Plans of Safe Care on a service case (increment 17), explicit commands (§6.8). Increment 132
 * (F4 phase 1): each PUT accepts an optional If-Match with the plan's version.
 */
@Controller('casework')
export class SafeCareController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly safeCare: SafeCareService,
  ) {}

  @Get('cases/:id/safe-care-plans')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, capabilitiesOf(p.permissions));
      return this.safeCare.list(tx, id);
    });
  }

  /** Increment 174 (CJAMS POSC Section I): today, the family worker, the unit and each SEN newborn. */
  @Get('cases/:id/safe-care-context')
  @RequirePermission('casework.case.read', 'read')
  context(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const row = await loadCase(tx, id);
      await assertCanRead(tx, row, a, capabilitiesOf(p.permissions));
      const { values, rows } = await this.safeCare.context(tx, row);
      return { values, rows };
    });
  }

  @Post('cases/:id/safe-care-plans')
  @RequirePermission('casework.case.use', 'use')
  start(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.safeCare.start(a, id, parseBody(StartBody, b).childPersonId, capabilitiesOf(p.permissions));
  }

  @Put('safe-care-plans/:planId/pads')
  @RequirePermission('casework.case.use', 'use')
  pads(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.safeCare.saveForm(
      a,
      planId,
      'pads',
      parseBody(FormBody, b).answers,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Put('safe-care-plans/:planId/plan')
  @RequirePermission('casework.case.use', 'use')
  plan(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.safeCare.saveForm(
      a,
      planId,
      'plan',
      parseBody(FormBody, b).answers,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('safe-care-plans/:planId/transitions/submit')
  @RequirePermission('casework.case.use', 'use')
  submit(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { supervisorId } = parseBody(SubmitBody, b ?? {});
    return this.safeCare.submit(a, planId, capabilitiesOf(p.permissions), supervisorId);
  }
}
