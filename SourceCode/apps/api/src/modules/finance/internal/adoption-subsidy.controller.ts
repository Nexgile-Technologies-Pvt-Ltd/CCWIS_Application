import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { AdoptionSubsidyAgreements } from './adoption-subsidy-agreements.js';
import { AdoptionSubsidyView } from './adoption-subsidy-view.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/);
const signature = z
  .discriminatedUnion('method', [
    z.object({ method: z.literal('drawn'), dataUrl: z.string().max(400_000) }),
    z.object({ method: z.literal('typed'), typedName: z.string().max(200) }),
  ])
  .nullable();
const TermsBody = z.object({
  agreementType: code.nullable().optional(),
  startOn: isoDate.nullable().optional(),
  underAppeal: z.boolean().optional(),
  offered: z.boolean().optional(),
  offerAcceptedOn: isoDate.nullable().optional(),
  provider1RefId: z.string().uuid().nullable().optional(),
  provider2RefId: z.string().uuid().nullable().optional(),
  singleParent: z.boolean().optional(),
  signer1SignedOn: isoDate.nullable().optional(),
  signer2SignedOn: isoDate.nullable().optional(),
  directorSignedOn: isoDate.nullable().optional(),
  signatures: z
    .object({ signer1: signature.optional(), signer2: signature.optional(), director: signature.optional() })
    .optional(),
  onlyIfSubsidyPaid: z.boolean().nullable().optional(),
  medicalOnly: z.boolean().optional(),
  comments: z.string().max(4000).nullable().optional(),
  placedFrom: code.nullable().optional(),
  placedBy: code.nullable().optional(),
});
const CreateBody = TermsBody.extend({ childPersonId: z.string().uuid() });

/**
 * Increment 282 (ADP3-23…3-33): the adoption subsidy agreements of a service case, on the adoption
 * planning page's "Adoption subsidy" stop. The case supervisor approves or rejects through the
 * approval inbox (or the stop's decision, which calls the inbox's decide), never on these routes.
 */
@Controller('finance')
export class AdoptionSubsidyController {
  constructor(
    private readonly agreements: AdoptionSubsidyAgreements,
    private readonly views: AdoptionSubsidyView,
  ) {}

  @Get('cases/:caseId/adoption-subsidy-agreements')
  @RequirePermission('finance.agreement.read', 'read')
  list(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Query('childPersonId') child: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const childPersonId = parseBody(z.string().uuid(), child);
    return this.views.view(a, caseId, childPersonId, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/adoption-subsidy-agreements')
  @RequirePermission('finance.agreement.use', 'use')
  create(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.agreements.create(a, caseId, parseBody(CreateBody, b), capabilitiesOf(p.permissions));
  }

  @Put('adoption-subsidy-agreements/:id')
  @RequirePermission('finance.agreement.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const terms = parseBody(TermsBody, b);
    return this.agreements.update(a, id, terms, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('adoption-subsidy-agreements/:id/transitions/submit')
  @RequirePermission('finance.agreement.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.agreements.submit(a, id, capabilitiesOf(p.permissions));
  }
}
