import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HttpCoreModule } from './common/http-core.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { AuthzModule } from './modules/authz/authz.module.js';
import { PermissionGuard } from './modules/authz/internal/permission.guard.js';
import { ConfigModule } from './modules/config/config.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { FormsModule } from './modules/forms/forms.module.js';
import { IntakeModule } from './modules/intake/intake.module.js';
import { CaseworkModule } from './modules/casework/casework.module.js';
import { ProviderModule } from './modules/provider/provider.module.js';
import { CourtModule } from './modules/court/court.module.js';
import { EligibilityModule } from './modules/eligibility/eligibility.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { IcwaModule } from './modules/icwa/icwa.module.js';
import { InvestigationModule } from './modules/investigation/investigation.module.js';
import { PersonModule } from './modules/person/person.module.js';
import { ReportingModule } from './modules/reporting/reporting.module.js';
import { IcpcModule } from './modules/icpc/icpc.module.js';
import { InterfacesModule } from './modules/interfaces/interfaces.module.js';
import { EsignModule } from './modules/esign/esign.module.js';
import { WorkflowModule } from './modules/workflow/workflow.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthenticationGuard } from './modules/platform/internal/authentication.guard.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { NotifyModule } from './modules/notify/notify.module.js';
import { MobileModule } from './modules/mobile/mobile.module.js';

/**
 * The modular monolith (engineering-standard §1). Guards run in order: authenticate the session,
 * then enforce the route's declared permission (default deny).
 */
@Module({
  imports: [
    HttpCoreModule,
    InfrastructureModule,
    PlatformModule,
    AuthzModule,
    ConfigModule,
    DocumentsModule,
    SearchModule,
    AuditModule,
    WorkflowModule,
    FormsModule,
    PersonModule,
    IntakeModule,
    InvestigationModule,
    ProviderModule,
    CaseworkModule,
    CourtModule,
    EligibilityModule,
    FinanceModule,
    IcwaModule,
    ReportingModule,
    IcpcModule,
    InterfacesModule,
    EsignModule,
    NotifyModule,
    // CCWIS Field mobile app (technical documentation §6, C1).
    MobileModule,
  ],
  providers: [
    { provide: APP_GUARD, useExisting: AuthenticationGuard },
    { provide: APP_GUARD, useExisting: PermissionGuard },
  ],
})
export class AppModule {}
