import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { EsignModule } from '../esign/esign.module.js';
import { InvestigationModule } from '../investigation/investigation.module.js';
import { NotifyModule } from '../notify/notify.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { BodyDiagramController, BodyDiagramViews } from './internal/body-diagram-views.js';
import { BodyDiagrams } from './internal/body-diagrams.js';
import { Briefcase } from './internal/briefcase.js';
import { CommandRunner } from './internal/commands.js';
import { DeviceRegistry } from './internal/devices.js';
import { ExceptionQueue } from './internal/exception-queue.js';
import { FileCommands } from './internal/file-commands.js';
import { ExceptionController, ExceptionViews } from './internal/exception-views.js';
import { MobileConfig } from './internal/mobile-config.js';
import { MobilePersonMerge } from './internal/mobile-person-merge.js';
import { MobileController } from './internal/mobile.controller.js';
import { WorkerSafety } from './internal/safety.js';
import { SafetyController, SafetyViews } from './internal/safety-views.js';
import { SafetyWatch } from './internal/safety-watch.js';

/**
 * Module `mobile` (CCWIS Field mobile app; technical documentation §6, §10 C1–C4, C8–C14, C16): the
 * device registry, the briefcase, the command ledger, the exception queue, worker safety and the
 * child body diagrams recorded on the device. The diagrams are the only case data it keeps, as only
 * the app records them (§11), and the case modules check each one. Cases, notes, assessments,
 * signatures and documents stay with their modules, which run the device's commands.
 */
@Module({
  imports: [
    PlatformModule,
    AuthzModule,
    AuditModule,
    ConfigModule,
    WorkflowModule,
    NotifyModule,
    DocumentsModule,
    InvestigationModule,
    CaseworkModule,
    EsignModule,
    PersonModule,
  ],
  controllers: [MobileController, SafetyController, ExceptionController, BodyDiagramController],
  providers: [
    MobileConfig,
    DeviceRegistry,
    Briefcase,
    ExceptionQueue,
    CommandRunner,
    WorkerSafety,
    SafetyViews,
    ExceptionViews,
    BodyDiagramViews,
    FileCommands,
    BodyDiagrams,
    MobilePersonMerge,
    SafetyWatch,
  ],
})
export class MobileModule {}
