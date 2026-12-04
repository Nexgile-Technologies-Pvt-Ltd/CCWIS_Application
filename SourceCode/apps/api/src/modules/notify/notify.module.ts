import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { ConfigModule } from '../config/config.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { EventDispatcher } from './internal/event-dispatcher.js';
import { InboxController } from './internal/inbox.controller.js';
import { InboxService } from './internal/inbox.service.js';
import { DbNotifier } from './internal/notifier.js';
import { NotifyConfig } from './internal/notify-config.js';
import { NotifyJobs } from './internal/notify-jobs.js';
import { RecipientResolver } from './internal/recipients.js';
import { INBOX_READER, NOTIFIER } from './notify.api.js';

/**
 * Module `notify` (increment 162; engineering-standard §1): notification subscriptions on core
 * events, reminders and escalation from timers, the per-user inbox and preferences, and the e-mail
 * channel's delivery outbox (sent by the worker).
 */
@Module({
  imports: [PlatformModule, AuthzModule, ConfigModule, DocumentsModule, WorkflowModule],
  controllers: [InboxController],
  providers: [
    NotifyConfig,
    RecipientResolver,
    { provide: NOTIFIER, useClass: DbNotifier },
    EventDispatcher,
    NotifyJobs,
    InboxService,
    // CCWIS Field mobile app: the inbox for the briefcase.
    { provide: INBOX_READER, useExisting: InboxService },
  ],
  exports: [NOTIFIER, INBOX_READER],
})
export class NotifyModule {}
