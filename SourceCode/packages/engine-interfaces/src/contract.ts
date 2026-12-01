import type { EventName } from '@ccwis/contracts';

/**
 * The integration adapter contract (increment 166; engineering-standard §6.7; PDS "Interfaces";
 * 45 CFR 1355.52(e) bidirectional data exchanges, 1355.53(a) modular design with business rules
 * kept apart from the core). An adapter is declared as data: what it consumes, how it maps, which
 * transports it may use and which settings an agency gives it. The core never knows a partner;
 * the runtime (worker) and the administration (API) read these definitions.
 */
export type AdapterDirection = 'outbound' | 'inbound' | 'both';

/**
 * Transports. `file` (a local drop folder) and `mock-http` (tests) are implemented; `http` and
 * `sftp` are declared for the real partners and refused until a release implements them (D-8).
 * `api` is inbound only: the partner calls the product's intake route with its service identity.
 */
export type TransportKind = 'file' | 'mock-http' | 'http' | 'sftp' | 'api';
export const IMPLEMENTED_TRANSPORTS: readonly TransportKind[] = ['file', 'mock-http', 'api'];

/** One setting an agency gives the adapter. `secret-ref` holds the NAME of a secret, never its value. */
export interface SettingField {
  readonly key: string;
  readonly label: string;
  readonly type: 'text' | 'boolean' | 'integer' | 'secret-ref';
  readonly required: boolean;
  /** For `text`: the value must match. */
  readonly pattern?: string;
  readonly min?: number;
  readonly max?: number;
}

/** A field copied from the source (the event payload) into the message, by dot path. */
export interface MappingField {
  readonly from: string;
  readonly to: string;
  readonly required: boolean;
}

/** A versioned mapping. Configurations pin a version; a new version never changes an old one. */
export interface AdapterMapping {
  readonly version: number;
  readonly fields: readonly MappingField[];
  /** Optional file name template for file transports: `{field}` is a mapped field. */
  readonly fileName?: string;
}

/** A field of an inbound message (strict: anything not declared is refused). */
export interface InboundField {
  readonly key: string;
  readonly type: 'text' | 'date' | 'uuid' | 'code';
  readonly required: boolean;
  readonly options?: readonly string[];
  readonly max?: number;
}

/** What an inbound adapter accepts and which module owns the message once it is valid. */
export interface InboundContract {
  readonly messageType: string;
  /** The owning module: it receives the validated message through its `<module>.api.ts` handler. */
  readonly owner: string;
  readonly fields: readonly InboundField[];
}

/**
 * Where the outbound body comes from. `event`: the mapped event fields as JSON. `outbound-file`:
 * a file the owning module froze when it published the event (the mapped field `fileId` names it),
 * so the adapter delivers exactly the approved output and rebuilds nothing.
 */
export type PayloadSource = 'event' | 'outbound-file';

/** Retry with back-off before a message is dead-lettered (data, not code: per adapter). */
export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
}

export interface AdapterDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly direction: AdapterDirection;
  /** Outbox events the adapter consumes (outbound and both). */
  readonly consumes: readonly EventName[];
  readonly transports: readonly TransportKind[];
  readonly payload: PayloadSource;
  readonly mappings: readonly AdapterMapping[];
  readonly settings: readonly SettingField[];
  readonly retry: RetryPolicy;
  readonly inbound?: InboundContract;
  /** The CFR section or requirement the adapter serves, for the monitor screen. */
  readonly cite: string;
}

/** What a transport is given: the body and the facts it needs, never a secret value in config. */
export interface OutboundEnvelope {
  readonly messageId: string;
  readonly idempotencyKey: string;
  readonly adapterId: string;
  readonly agencyId: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly body: string;
  readonly sha256: string;
  readonly settings: Readonly<Record<string, unknown>>;
}

/** A named endpoint resolved at runtime from the deployment (folder, URL); never stored in the DB. */
export interface ResolvedEndpoint {
  readonly name: string;
  readonly location: string;
  /** Secret values resolved by name from the vault or the environment, for this delivery only. */
  readonly secrets: Readonly<Record<string, string>>;
}

export interface DeliveryReceipt {
  /** The partner's or the transport's reference (a file name, an acknowledgement id). */
  readonly reference: string;
}

export interface Transport {
  readonly kind: TransportKind;
  deliver(endpoint: ResolvedEndpoint, envelope: OutboundEnvelope): Promise<DeliveryReceipt>;
}

/** A failure retrying cannot fix (refused by the partner, misconfiguration): dead-lettered at once. */
export class PermanentDeliveryError extends Error {
  override readonly name = 'PermanentDeliveryError';
}
