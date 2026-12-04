import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { ApprovalService } from './internal/approval.service.js';
import { ConfigDefinitionReader } from './internal/definition-reader.js';
import { DbApprovalQueue, DbNumbering, DbTimers } from './internal/queue-services.js';
import { DbCaseAssignments } from './internal/case-assignments.js';
import { WorkController } from './internal/work.controller.js';
import { ApprovalTrailController } from './internal/approval-trail.controller.js';
import { WorkQueueService } from './internal/work-queue.service.js';
import { JobRunner } from './internal/job-runner.js';
import { AssessmentFollowUpTasks } from './internal/assessment-follow-up-tasks.js';
import { WorkloadController } from './internal/workload.controller.js';
import { WorkloadService } from './internal/workload.service.js';
import {
  APPROVAL_QUEUE,
  APPROVAL_INBOX,
  APPROVAL_REGISTRY,
  APPROVAL_UNITS,
  type ApprovalUnitsRegistry,
  DEFINITION_READER,
  NUMBERING,
  RECORD_FACTS,
  SCHEDULED_JOBS,
  TIMERS,
  CASE_ASSIGNMENTS,
  WORKLOAD_SOURCES,
} from './workflow.api.js';

/** Module `workflow`: definitions, one approval queue, timers, numbering, work queues (§6.1). */
@Module({
  imports: [PlatformModule, AuthzModule],
  controllers: [WorkController, WorkloadController, ApprovalTrailController],
  providers: [
    ApprovalService,
    WorkQueueService,
    WorkloadService,
    { provide: WORKLOAD_SOURCES, useExisting: WorkloadService },
    { provide: APPROVAL_REGISTRY, useExisting: ApprovalService },
    // CCWIS Field mobile app: the approval inbox for the briefcase.
    { provide: APPROVAL_INBOX, useExisting: ApprovalService },
    {
      provide: APPROVAL_UNITS,
      useFactory: (s: ApprovalService): ApprovalUnitsRegistry => ({ register: (u) => s.registerUnits(u) }),
      inject: [ApprovalService],
    },
    { provide: DEFINITION_READER, useClass: ConfigDefinitionReader },
    // Increment 162: record units and numbers for notifications.
    { provide: RECORD_FACTS, useExisting: ApprovalService },
    { provide: APPROVAL_QUEUE, useClass: DbApprovalQueue },
    { provide: TIMERS, useClass: DbTimers },
    { provide: CASE_ASSIGNMENTS, useClass: DbCaseAssignments },
    { provide: NUMBERING, useClass: DbNumbering },
    JobRunner,
    // Increment 205: follow-up facts become due items (timers) on the case.
    AssessmentFollowUpTasks,
    { provide: SCHEDULED_JOBS, useExisting: JobRunner },
  ],
  exports: [
    CASE_ASSIGNMENTS,
    WORKLOAD_SOURCES,
    APPROVAL_REGISTRY,
    APPROVAL_UNITS,
    DEFINITION_READER,
    APPROVAL_QUEUE,
    APPROVAL_INBOX,
    TIMERS,
    NUMBERING,
    RECORD_FACTS,
    SCHEDULED_JOBS,
    JobRunner,
  ],
})
export class WorkflowModule {}
