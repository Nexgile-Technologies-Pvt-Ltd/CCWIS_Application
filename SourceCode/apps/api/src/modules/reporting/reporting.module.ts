import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { CourtModule } from '../court/court.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { IcwaModule } from '../icwa/icwa.module.js';
import { EligibilityModule } from '../eligibility/eligibility.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { AfcarsController } from './internal/afcars.controller.js';
import { AfcarsService } from './internal/afcars.service.js';
import { AfcarsFileService } from './internal/afcars-file.service.js';
import { AfcarsRetiredCodes } from './internal/afcars-retired-codes.js';
import { AfcarsTransmission } from './internal/afcars-transmission.js';
import { InterfacesModule } from '../interfaces/interfaces.module.js';
import { NytdController } from './internal/nytd.controller.js';
import { NytdService } from './internal/nytd.service.js';
import { QaReviewController } from './internal/qa-review.controller.js';
import { QaReviewService } from './internal/qa-review.service.js';
import { QaResultsService } from './internal/qa-results.service.js';
import { QaReviewWorkController } from './internal/qa-review-work.controller.js';
import { QaReviewWorkService } from './internal/qa-review-work.service.js';
import { ConfigModule } from '../config/config.module.js';
import { FormsModule } from '../forms/forms.module.js';

/** Module `reporting`: federal extracts derived from the canonical model (ADR-006); AFCARS first (increment 31), NYTD (increment 159). */
@Module({
  imports: [
    WorkflowModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    CaseworkModule,
    EligibilityModule,
    CourtModule,
    IcwaModule,
    FinanceModule,
    ConfigModule,
    FormsModule,
    ProviderModule,
    InterfacesModule,
  ],
  controllers: [AfcarsController, NytdController, QaReviewController, QaReviewWorkController],
  providers: [
    AfcarsService,
    AfcarsFileService,
    AfcarsTransmission,
    AfcarsRetiredCodes,
    NytdService,
    QaReviewService,
    QaReviewWorkService,
    QaResultsService,
  ],
})
export class ReportingModule {}
