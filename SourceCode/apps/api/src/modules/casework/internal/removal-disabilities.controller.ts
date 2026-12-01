import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { RemovalDisabilities } from './removal-disabilities.js';

const code = z.string().trim().min(1).max(64);
const day = z.string().date();
const DisabilitiesBody = z.object({
  diagnosed: code.nullable(),
  conditions: z.record(code, z.enum(['yes', 'no', 'unknown'])),
  details: z
    .record(
      code,
      z.object({
        startOn: day.optional(),
        endOn: day.optional(),
        evaluator: z.string().trim().max(200).optional(),
      }),
    )
    .optional(),
});

/**
 * Increment 242 (B4, OOH-21): the removal form's Disability Details band. GET HISTORY reads the
 * child's Disabilities/Special Needs from the profile; Save writes the answers back to it.
 */
@Controller('casework')
export class RemovalDisabilitiesController {
  constructor(private readonly disabilities: RemovalDisabilities) {}

  @Get('cases/:id/children/:personId/disabilities')
  @RequirePermission('casework.case.read', 'read')
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.disabilities.history(a, id, personId, capabilitiesOf(p.permissions));
  }

  @Put('cases/:id/children/:personId/disabilities')
  @RequirePermission('casework.case.use', 'use')
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.disabilities.save(
      a,
      id,
      personId,
      parseBody(DisabilitiesBody, b),
      capabilitiesOf(p.permissions),
    );
  }
}
