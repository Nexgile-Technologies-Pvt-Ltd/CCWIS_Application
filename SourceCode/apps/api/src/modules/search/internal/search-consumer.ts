import { generateAuthToken } from 'aws-msk-iam-sasl-signer-js';
import { Kafka, type KafkaConfig, type KafkaMessage } from 'kafkajs';
import type { SearchChange } from '../search.api.js';

/** Topic per owning module, as the outbox publisher names them: `person.Person.Merged.v1` → `ccwis.person`. */
export const topicFor = (eventName: string): string => `ccwis.${eventName.split('.')[0] ?? 'unknown'}`;

/** One message from the stream, read back into the event the indexer handles. */
export interface StreamEvent {
  readonly eventId: string;
  readonly agencyId: string;
  readonly change: SearchChange;
}

/** The outbox envelope (apps/worker outbox-publisher.ts `toMessage`), or null when it is not one. */
export function readMessage(message: Pick<KafkaMessage, 'value' | 'headers'>): StreamEvent | null {
  const header = (name: string) => {
    const v = message.headers?.[name];
    return v === undefined ? '' : String(Array.isArray(v) ? v[0] : v);
  };
  const agencyId = header('agency-id');
  if (!agencyId || !message.value) return null;
  try {
    const body = JSON.parse(message.value.toString()) as {
      name?: unknown;
      aggregateId?: unknown;
      payload?: unknown;
    };
    if (typeof body.name !== 'string' || typeof body.aggregateId !== 'string') return null;
    const payload =
      body.payload && typeof body.payload === 'object' ? (body.payload as Record<string, unknown>) : {};
    return {
      eventId: header('event-id'),
      agencyId,
      change: { name: body.name, aggregateId: body.aggregateId, payload },
    };
  } catch {
    return null;
  }
}

export interface ConsumerOptions {
  readonly brokers: readonly string[];
  /** Amazon MSK: TLS and IAM authentication with the pod's role. */
  readonly awsRegion?: string | undefined;
  /** The events the indexer handles; the topics follow from them. */
  readonly events: readonly string[];
  /** Only this tenant's events are handled (ADR-0001: one installation per agency). */
  readonly agencyId: string;
  readonly handle: (event: StreamEvent) => Promise<void>;
  readonly log: (line: string) => void;
}

const ATTEMPTS = 3;

/**
 * Increment 164: the search indexer's stream consumer (consumer group `ccwis-search-indexer`).
 * At-least-once: the offset is committed after the event is handled; handling is idempotent (the
 * entry is rebuilt from the database), so a re-delivery is harmless. An event that still fails
 * after three attempts is logged by id and skipped, so one bad event cannot stop the index; the
 * next full reindex repairs that entry.
 */
export async function runSearchConsumer(options: ConsumerOptions): Promise<() => Promise<void>> {
  const auth: Partial<KafkaConfig> = options.awsRegion
    ? {
        ssl: true,
        sasl: {
          mechanism: 'oauthbearer',
          oauthBearerProvider: async () => ({
            value: (await generateAuthToken({ region: options.awsRegion! })).token,
          }),
        },
      }
    : {};
  const kafka = new Kafka({ clientId: 'ccwis-search-indexer', brokers: [...options.brokers], ...auth });
  const consumer = kafka.consumer({ groupId: 'ccwis-search-indexer' });
  const wanted = new Set(options.events);
  await consumer.connect();
  await consumer.subscribe({ topics: [...new Set(options.events.map(topicFor))], fromBeginning: true });
  await consumer.run({
    eachMessage: async ({ message }) => {
      const event = readMessage(message);
      if (!event || event.agencyId !== options.agencyId || !wanted.has(event.change.name)) return;
      for (let attempt = 1; ; attempt++) {
        try {
          await options.handle(event);
          return;
        } catch (err) {
          const why = err instanceof Error ? err.name : 'unknown';
          if (attempt >= ATTEMPTS) {
            options.log(`search indexer skipped event ${event.eventId} (${event.change.name}): ${why}`);
            return;
          }
          await new Promise((r) => setTimeout(r, 500 * attempt));
        }
      }
    },
  });
  return () => consumer.disconnect();
}
