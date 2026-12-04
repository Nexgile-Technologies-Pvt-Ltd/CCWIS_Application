import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { EsignService } from './esign.service.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const EnvelopeBody = z.object({
  documentId: z.string().uuid(),
  childPersonId: z.string().uuid(),
  title: z.string().trim().min(3).max(200),
  signers: z
    .array(
      z.object({
        role: code,
        name: z.string().trim().min(2).max(200),
        personId: z.string().uuid().optional(),
        delivery: code,
      }),
    )
    .min(1)
    .max(10),
});
const SignBody = z.object({
  method: z.enum(['typed', 'drawn']),
  typedName: z.string().trim().min(2).max(200),
  drawnImage: z.string().max(200_000).optional(),
  identityCheck: code,
  attested: z.boolean(),
});
const VoidBody = z.object({ reason: z.string().trim().min(5).max(2000) });

/** E-signature envelopes on a case (increment 69). */
@Controller('esign')
export class EsignController {
  constructor(private readonly esign: EsignService) {}

  @Get('cases/:caseId/envelopes')
  @RequirePermission('esign.envelope.read', 'read')
  list(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.esign.list(a, caseId, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/envelopes')
  @RequirePermission('esign.envelope.use', 'use')
  create(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.esign.create(a, caseId, parseBody(EnvelopeBody, b), capabilitiesOf(p.permissions));
  }

  @Post('envelopes/:id/transitions/send')
  @RequirePermission('esign.envelope.use', 'use')
  send(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.esign.send(a, id, capabilitiesOf(p.permissions));
  }

  @Post('envelopes/:id/signers/:signerId/sign')
  @RequirePermission('esign.envelope.use', 'use')
  sign(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('signerId', ParseUUIDPipe) signerId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.esign.sign(a, id, signerId, parseBody(SignBody, b), capabilitiesOf(p.permissions));
  }

  @Post('envelopes/:id/transitions/void')
  @RequirePermission('esign.envelope.use', 'use')
  void(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.esign.void(a, id, parseBody(VoidBody, b).reason, capabilitiesOf(p.permissions));
  }
}

/** The same body for the CCWIS Field mobile app's `esign.sign` command (field-signatures.ts). */
export { SignBody };
