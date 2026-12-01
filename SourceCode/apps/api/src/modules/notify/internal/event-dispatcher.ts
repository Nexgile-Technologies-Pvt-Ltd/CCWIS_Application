import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type PublishedEvent, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { NOTIFIER, type Notifier, NOTIFY_TABLES } from '../notify.api.js';
import { NotifyConfig } from './notify-config.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/**
 * Increment 162 (phase 2 §4.6 "agencies cannot invent events but can subscribe to any"): every
 * domain event, in the transaction that publishes it, is looked up in `notify.subscriptions`
 * (inputs: event name and the payload's kind). Each matching row is one notification: its type,
 * audience, template and priority, and where the event's record is (`recordType`, or the payload's
 * `recordType`; `recordField`: `aggregate` or a payload field).
 */
@Injectable()
export class EventDispatcher implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly config: NotifyConfig,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
  ) {}

  onModuleInit(): void {
    this.uow.subscribe((tx, event) => this.dispatch(tx, event));
  }

  async dispatch(tx: Tx, event: PublishedEvent): Promise<void> {
    const p = event.payload;
    const { rows, ref } = await this.config.rows(tx, NOTIFY_TABLES.subscriptions, {
      event: event.name,
      kind: text(p['kind']),
    });
    for (const [i, row] of rows.entries()) {
      const recordType = text(row['recordType']) || text(p['recordType']);
      const field = text(row['recordField']) || 'aggregate';
      const recordId = field === 'aggregate' ? event.aggregateId : text(p[field]);
      await this.notifier.notify(tx, {
        trigger: event.name,
        dedupeKey: `event:${event.id}:${i}`,
        type: text(row['type']),
        template: text(row['template']),
        priority: text(row['priority']) || 'normal',
        audience: text(row['audience']),
        record: recordType && UUID.test(recordId) ? { type: recordType, id: recordId } : null,
        payload: p,
        values: { title: text(p['title']), status: text(p['status']) },
        ruleRef: ref,
      });
    }
  }
}
