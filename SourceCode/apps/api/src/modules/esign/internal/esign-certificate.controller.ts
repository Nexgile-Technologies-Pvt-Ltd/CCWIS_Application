import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { EsignCertificate } from './esign-certificate.js';

/** The printable signature certificate of an executed envelope (increment 76, Q70-1). */
@Controller('esign')
export class EsignCertificateController {
  constructor(private readonly certificates: EsignCertificate) {}

  @Get('envelopes/:id/certificate')
  @RequirePermission('esign.envelope.read', 'read')
  certificate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.certificates.certificate(a, id, capabilitiesOf(p.permissions));
  }
}
