import { CourtPersonMerge } from './internal/court-person-merge.js';
import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { IcwaModule } from '../icwa/icwa.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { COURT_ORDER_LISTENERS, COURT_READER } from './court.api.js';
import { CourtOrderListenerRegistry } from './internal/court-order-listeners.js';
import { CourtController } from './internal/court.controller.js';
import { CourtService } from './internal/court.service.js';
import { CourtRecordsService } from './internal/court-records.service.js';
import { CourtFilingService } from './internal/court-filing.service.js';
import { DbCourtReader } from './internal/court.reader.js';
import { CourtTimers } from './internal/court.timers.js';
import { CourtViews } from './internal/court.views.js';
import { CourtOohFacts } from './internal/court-ooh-facts.js';

/** Module `court`: petitions, hearings, orders and findings, legal custody, parental rights (§2.8). */
@Module({
  imports: [
    WorkflowModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    ConfigModule,
    CaseworkModule,
    IcwaModule,
  ],
  controllers: [CourtController],
  providers: [
    CourtPersonMerge,
    CourtService,
    CourtRecordsService,
    CourtFilingService,
    CourtTimers,
    CourtViews,
    DbCourtReader,
    { provide: COURT_READER, useExisting: DbCourtReader },
    // Increment 274 (D3): finance follows the order of custody and guardianship.
    CourtOrderListenerRegistry,
    { provide: COURT_ORDER_LISTENERS, useExisting: CourtOrderListenerRegistry },
    CourtOohFacts,
  ],
  exports: [COURT_READER, COURT_ORDER_LISTENERS],
})
export class CourtModule {}
