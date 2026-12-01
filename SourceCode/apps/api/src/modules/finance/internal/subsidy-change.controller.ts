import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SubsidyChangeView } from './subsidy-change-view.js';
import { SubsidyChanges } from './subsidy-changes.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SwitchBody = z.object({
  effectiveOn: isoDate,
  reason: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/),
  notes: z.string().max(4000).nullable().optional(),
  toProviderRefId: z.string().uuid().nullable().optional(),
});
const ExtensionBody = z.object({
  extendTo: isoDate,
  reason: z.string().max(500).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});
const ForCaseQuery = z.object({
  childPersonId: z.string().uuid(),
  program: z.enum(['guardianship', 'adoption']),
});

/**
 * Increment 279 (GAP1-43; the client documents' switch rule): changes to an approved guardianship or
 * adoption subsidy agreement (switch the guardian or adoptive parent; extension past 18). Each request
 * is sent for approval as it is saved; the case supervisor decides through the approval inbox (or the
 * screen, which uses the same decision endpoint).
 */
@Controller('finance')
export class SubsidyChangeController {
  constructor(
    private readonly changes: SubsidyChanges,
    private readonly view: SubsidyChangeView,
  ) {}

  @Get('cases/:caseId/subsidy-changes')
  @RequirePermission('finance.agreement.read', 'read')
  forCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Query() q: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { childPersonId, program } = parseBody(ForCaseQuery, q);
    return this.view.forCase(a, caseId, childPersonId, program, capabilitiesOf(p.permissions));
  }

  @Get('subsidy-changes/:id')
  @RequirePermission('finance.agreement.read', 'read')
  locate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.view.locate(a, id, capabilitiesOf(p.permissions));
  }

  @Post('subsidy-agreements/:agreementId/switches')
  @RequirePermission('finance.agreement.use', 'use')
  requestSwitch(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.changes.requestSwitch(
      a,
      agreementId,
      parseBody(SwitchBody, b),
      capabilitiesOf(p.permissions),
    );
  }

  @Post('subsidy-agreements/:agreementId/extensions')
  @RequirePermission('finance.agreement.use', 'use')
  requestExtension(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.changes.requestExtension(
      a,
      agreementId,
      parseBody(ExtensionBody, b),
      capabilitiesOf(p.permissions),
    );
  }
}
