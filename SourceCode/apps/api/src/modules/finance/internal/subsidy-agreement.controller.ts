import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SubsidyAgreementView } from './subsidy-agreement-view.js';
import { SubsidyAgreements } from './subsidy-agreements.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/);
const signature = z
  .discriminatedUnion('method', [
    z.object({ method: z.literal('drawn'), dataUrl: z.string().max(400_000) }),
    z.object({ method: z.literal('typed'), typedName: z.string().max(200) }),
  ])
  .nullable();
const answer = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);
const TermsBody = z.object({
  agreementType: code.nullable().optional(),
  signer1SignedOn: isoDate.nullable().optional(),
  signer2SignedOn: isoDate.nullable().optional(),
  directorSignedOn: isoDate.nullable().optional(),
  signedDocumentUploaded: z.boolean().optional(),
  checklistAnswers: z.record(z.string().max(80), answer).optional(),
  signatures: z
    .object({ signer1: signature.optional(), signer2: signature.optional(), director: signature.optional() })
    .optional(),
});
const CreateBody = TermsBody.extend({ childPersonId: z.string().uuid() });
const Program = z.enum(['guardianship', 'adoption']);

/**
 * Increment 274 (GAP1-33…1-41, GAP2-6): the guardianship agreements of a service case. The case
 * supervisor approves or denies through the approval inbox (or the step's decision, which calls the
 * inbox's decide), never on these routes.
 */
@Controller('finance')
export class SubsidyAgreementController {
  constructor(
    private readonly agreements: SubsidyAgreements,
    private readonly views: SubsidyAgreementView,
  ) {}

  @Get('cases/:caseId/subsidy-agreements')
  @RequirePermission('finance.agreement.read', 'read')
  list(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Query('program') program: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const prog = parseBody(Program.default('guardianship'), program);
    return this.views.view(a, caseId, prog, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/subsidy-agreements')
  @RequirePermission('finance.agreement.use', 'use')
  create(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.agreements.create(a, caseId, parseBody(CreateBody, b), capabilitiesOf(p.permissions));
  }

  @Put('subsidy-agreements/:id')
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

  @Post('subsidy-agreements/:id/transitions/submit')
  @RequirePermission('finance.agreement.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.agreements.submit(a, id, capabilitiesOf(p.permissions));
  }
}
