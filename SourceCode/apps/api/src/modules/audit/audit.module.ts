import { Module } from '@nestjs/common';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { RECORD_VIEWS, ROW_HISTORY } from './audit.api.js';
import { AuditController, AuditService } from './internal/audit.service.js';

/** Module `audit` (increment 136, F3): sealing, integrity, export, record views and row history. */
@Module({
  imports: [WorkflowModule, PlatformModule],
  controllers: [AuditController],
  providers: [
    AuditService,
    { provide: RECORD_VIEWS, useExisting: AuditService },
    { provide: ROW_HISTORY, useExisting: AuditService },
  ],
  exports: [RECORD_VIEWS, ROW_HISTORY],
})
export class AuditModule {}
