import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ChangeBody, HealthMedicationService, RefillBody } from './health-medication.js';

/**
 * Health › Medication Including Psychotropic row actions (video 10 validation, increment 217):
 * refill, medication change and the record's audit log. Edit and delete are the profile's health
 * section routes. Writes send the record version (If-Match).
 */
@Controller('persons')
export class HealthMedicationController {
  constructor(private readonly medications: HealthMedicationService) {}

  @Post(':id/health/medications/:itemId/refill')
  @RequirePermission('person.person.use', 'use')
  refill(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.medications.refill(
      a,
      id,
      itemId,
      parseIfMatch(ifMatch),
      parseBody(RefillBody, b),
      capabilitiesOf(p.permissions),
    );
  }

  @Post(':id/health/medications/:itemId/change')
  @RequirePermission('person.person.use', 'use')
  change(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.medications.change(
      a,
      id,
      itemId,
      parseIfMatch(ifMatch),
      parseBody(ChangeBody, b),
      capabilitiesOf(p.permissions),
    );
  }

  @Get(':id/health/medications/:itemId/audit-log')
  @RequirePermission('person.person.read', 'read')
  auditLog(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.medications.auditLog(a, id, itemId, capabilitiesOf(p.permissions));
  }
}
