import { generateAuthToken } from 'aws-msk-iam-sasl-signer-js';
import { Kafka, type KafkaConfig, type Producer } from 'kafkajs';
import type { EventProducer, OutboxMessage } from './outbox-publisher.js';

/** Kafka-protocol producer (Redpanda in the dev stack, Amazon MSK in AWS). Idempotent producer on. */
export class KafkaEventProducer implements EventProducer {
  private readonly producer: Producer;
  private connected = false;

  /** With awsRegion set (Amazon MSK), TLS and IAM authentication with the pod's role; no password. */
  constructor(brokers: readonly string[], awsRegion?: string) {
    const auth: Partial<KafkaConfig> = awsRegion
      ? {
          ssl: true,
          sasl: {
            mechanism: 'oauthbearer',
            oauthBearerProvider: async () => ({
              value: (await generateAuthToken({ region: awsRegion })).token,
            }),
          },
        }
      : {};
    this.producer = new Kafka({ clientId: 'ccwis-worker', brokers: [...brokers], ...auth }).producer({
      idempotent: true,
      maxInFlightRequests: 1,
    });
  }

  async send(topic: string, messages: readonly OutboxMessage[]): Promise<void> {
    if (!this.connected) {
      await this.producer.connect();
      this.connected = true;
    }
    await this.producer.send({ topic, acks: -1, messages: messages.map((m) => ({ ...m })) });
  }

  async close(): Promise<void> {
    if (this.connected) await this.producer.disconnect();
  }
}
