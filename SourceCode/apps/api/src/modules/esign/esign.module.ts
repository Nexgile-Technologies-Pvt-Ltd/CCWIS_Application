import { EsignPersonMerge } from './internal/esign-person-merge.js';
import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { EsignCertificateController } from './internal/esign-certificate.controller.js';
import { EsignCertificate } from './internal/esign-certificate.js';
import { EsignController } from './internal/esign.controller.js';
import { PersonModule } from '../person/person.module.js';
import { EsignService } from './internal/esign.service.js';
import { EsignDocumentBinding } from './internal/esign-document-binding.js';
import { EsignFieldWork } from './internal/field-signatures.js';
import { ESIGN_FIELD } from './esign.api.js';

/** Module `esign`: native e-signature of case documents (increment 69; D-1, D-3). */
@Module({
  imports: [
    PlatformModule,
    AuthzModule,
    ConfigModule,
    WorkflowModule,
    CaseworkModule,
    DocumentsModule,
    PersonModule,
  ],
  controllers: [EsignController, EsignCertificateController],
  providers: [
    EsignPersonMerge,
    EsignService,
    EsignCertificate,
    EsignDocumentBinding,
    // CCWIS Field mobile app: in-person signatures on the device (MOB-SIG-01, MOB-SIG-02).
    { provide: ESIGN_FIELD, useClass: EsignFieldWork },
  ],
  exports: [ESIGN_FIELD],
})
export class EsignModule {}
