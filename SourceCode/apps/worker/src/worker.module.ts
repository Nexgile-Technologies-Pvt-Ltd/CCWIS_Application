import { Module } from '@nestjs/common';
import { AdapterRuntimeService } from './adapters/adapter-runtime.service.js';
import { HeartbeatService } from './heartbeat.service.js';
import { NotificationDeliveryService } from './notify/notification-delivery.service.js';
import { OutboxService } from './outbox/outbox.service.js';

/**
 * Queue and schedule consumers (engineering-standard §1): workflow timers (pg-boss), outbox
 * publishing, notifications, extracts, search indexing and document generation arrive as
 * separate providers from increment 0b on. Increment 162: the notification e-mail channel.
 * Increment 166: the adapter runtime.
 *
 * Increment 164: search indexing consumes what this worker publishes, but runs as the API's
 * `dist/cli/search-indexer.js` entry point (same codebase, another process): each module's indexer
 * lives behind its contract in apps/api, so the indexer runs with the modules.
 */
@Module({ providers: [HeartbeatService, OutboxService, NotificationDeliveryService, AdapterRuntimeService] })
export class WorkerModule {}
