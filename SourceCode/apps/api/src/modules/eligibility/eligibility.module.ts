import { EligibilityPersonMerge } from './internal/eligibility-person-merge.js';
import { Module } from '@nestjs/common';
import { IveApprovalUnits } from './internal/ive-approval-units.js';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { CourtModule } from '../court/court.module.js';
import { FormsModule } from '../forms/forms.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { IVE_FUNDING, SUBSIDY_IVE_ELIGIBILITY, SUBSIDY_IVE_OPENER } from './eligibility.api.js';
import { IveSubsidyOpener } from './internal/ive-subsidy-opener.js';
import { IveSubsidyFunding } from './internal/ive-subsidy-funding.js';
import { IveAcaStatus } from './internal/ive-aca-status.js';
import { IveController } from './internal/ive.controller.js';
import { IveEvaluator } from './internal/ive-evaluator.js';
import { IveService } from './internal/ive.service.js';
import { DeemingCalculator } from './internal/deeming-calculator.js';
import { IveHouseholdController } from './internal/ive-household.js';
import { IveInherited } from './internal/ive-inherited.js';
import { IvePeriodSync } from './internal/ive-period-sync.js';
import { IveAssistanceController } from './internal/ive-assistance.controller.js';
import { IveAssistanceEvaluator } from './internal/ive-assistance-evaluator.js';
import { IveAssistancePeriods } from './internal/ive-assistance-periods.js';
import { IveAssistanceService } from './internal/ive-assistance.service.js';
import { IveAcaSender } from './internal/ive-aca-send.js';
import { IveAssistanceDisplay } from './internal/ive-assistance-display.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { IveRecordsController } from './internal/ive-records.controller.js';
import { IveRows } from './internal/ive-rows.js';
import { IveSubjectAccess } from './internal/ive-subject-access.js';

/** Module `eligibility`: Title IV-E foster care determinations (FD 11; increment 13). */
@Module({
  imports: [
    WorkflowModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    ConfigModule,
    FormsModule,
    CaseworkModule,
    CourtModule,
    ProviderModule,
    DocumentsModule,
  ],
  controllers: [IveController, IveHouseholdController, IveAssistanceController, IveRecordsController],
  providers: [
    EligibilityPersonMerge,
    IveApprovalUnits,
    IveService,
    IveEvaluator,
    DeemingCalculator,
    IveInherited,
    IvePeriodSync,
    IveAssistanceService,
    IveAcaSender,
    IveAssistanceDisplay,
    IveAssistanceEvaluator,
    IveAssistancePeriods,
    IveRows,
    IveSubjectAccess,
    // Increment 273 (Q8): the subsidy payment run's funding source.
    IveSubsidyFunding,
    // Increment 281 (ADP2-30, ADP3-12): the ACA status on the adoption planning stop.
    IveAcaStatus,
    { provide: IVE_FUNDING, useExisting: IveService },
    { provide: SUBSIDY_IVE_ELIGIBILITY, useExisting: IveSubsidyFunding },
    // Increment 274 (Q8 (a)): the approved guardianship agreement opens the IV-E determination.
    IveSubsidyOpener,
    { provide: SUBSIDY_IVE_OPENER, useExisting: IveSubsidyOpener },
  ],
  exports: [IVE_FUNDING, SUBSIDY_IVE_ELIGIBILITY, SUBSIDY_IVE_OPENER],
})
export class EligibilityModule {}
