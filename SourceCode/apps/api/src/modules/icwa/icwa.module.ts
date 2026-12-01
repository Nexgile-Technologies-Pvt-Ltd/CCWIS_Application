import { IcwaPersonMerge } from './internal/icwa-person-merge.js';
import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { IntakeModule } from '../intake/intake.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { ICWA_AFCARS_SOURCE, ICWA_READER } from './icwa.api.js';
import { IcwaAccess } from './internal/icwa-access.js';
import { IcwaAfcars } from './internal/icwa-afcars.js';
import { IcwaController } from './internal/icwa.controller.js';
import { IcwaNotices } from './internal/icwa-notices.service.js';
import { IcwaService } from './internal/icwa.service.js';
import { IcwaTransferController } from './internal/icwa-transfer.controller.js';
import { IcwaTransfers } from './internal/icwa-transfers.service.js';
import { IcwaDisclosures } from './internal/icwa-disclosures.service.js';
import { IcwaEarlyNotices } from './internal/icwa-early-notices.service.js';
import { IcwaRecordsController } from './internal/icwa-records.controller.js';
import { IcwaActiveEfforts } from './internal/icwa-active-efforts.service.js';
import { IcwaCompliance } from './internal/icwa-compliance.service.js';
import { IcwaEmergency } from './internal/icwa-emergency.service.js';
import { IcwaEmergencyController } from './internal/icwa-emergency.controller.js';
import { IcwaMifpaCourtController } from './internal/icwa-mifpa-court.controller.js';
import { IcwaPreferences } from './internal/icwa-preferences.service.js';
import { IcwaTransferReviews } from './internal/icwa-transfer-reviews.service.js';
import { IcwaWitnessConsent } from './internal/icwa-witness-consent.service.js';

/** Module `icwa`: Indian Child Welfare Act inquiry, affiliation, determination, notices (increment 16) and transfers of jurisdiction (increment 22). */
@Module({
  imports: [
    WorkflowModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    ConfigModule,
    CaseworkModule,
    DocumentsModule,
    IntakeModule,
  ],
  controllers: [
    IcwaController,
    IcwaTransferController,
    IcwaRecordsController,
    IcwaMifpaCourtController,
    IcwaEmergencyController,
  ],
  providers: [
    IcwaPersonMerge,
    IcwaAccess,
    IcwaService,
    IcwaNotices,
    IcwaTransfers,
    IcwaDisclosures,
    IcwaEarlyNotices,
    // Increment 179 (MIFPA court records).
    IcwaActiveEfforts,
    IcwaPreferences,
    IcwaWitnessConsent,
    IcwaEmergency,
    IcwaTransferReviews,
    IcwaCompliance,
    { provide: ICWA_READER, useExisting: IcwaNotices },
    IcwaAfcars,
    { provide: ICWA_AFCARS_SOURCE, useExisting: IcwaAfcars },
  ],
  exports: [ICWA_READER, ICWA_AFCARS_SOURCE],
})
export class IcwaModule {}
