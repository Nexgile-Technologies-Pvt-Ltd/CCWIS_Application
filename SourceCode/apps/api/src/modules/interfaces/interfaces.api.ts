import type { PermissionKey } from '@ccwis/contracts';
import type { Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `interfaces` module (increment 166; engineering-standard §1 "interfaces",
 * §6.7; 45 CFR 1355.52(e) bidirectional data exchanges, 1355.53(a) modular design). Domain modules
 * never know a partner: they freeze an output for delivery and publish their own event; an inbound
 * message reaches them, validated, through the handler they register for its message type.
 */
export const INTERFACE_PERMISSIONS = {
  /** The interface monitor: adapters, configuration, exchange log. */
  read: 'interfaces.adapter.read',
  /** Configure an agency's adapters (enable, schedule, mapping version, endpoint, settings). */
  manage: 'interfaces.adapter.manage',
  /** Replay a dead-lettered message. */
  replay: 'interfaces.exchange.replay',
  /** A partner's service identity submits inbound messages. */
  inbound: 'interfaces.inbound.submit',
} as const satisfies Record<string, PermissionKey>;

export const ADAPTER_CONFIG_RECORD = 'interfaces.adapter-config';
export const EXCHANGE_MESSAGE_RECORD = 'interfaces.exchange-message';

/** A module's output frozen for delivery: what was approved is what an adapter sends. */
export interface OutboundFileInput {
  /** The kind of file (`afcars-ooh`); one file per kind and source record. */
  readonly kind: string;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly content: string;
}
export interface OutboundFiles {
  /** Freezes the file (replacing an earlier one for the same source) and returns its id and hash. */
  stage(tx: Tx, file: OutboundFileInput): Promise<{ readonly fileId: string; readonly sha256: string }>;
}
export const OUTBOUND_FILES = Symbol('OUTBOUND_FILES');

/**
 * The owning module's handler for one inbound message type (dependency inversion, as the approval
 * registry): it receives the validated fields in the intake transaction and applies them through
 * its own rules. A `DomainError` refuses the message (recorded as rejected with the reason).
 */
export interface InboundHandler {
  readonly messageType: string;
  /** The module that owns the message (must match the adapter's contract). */
  readonly owner: string;
  handOff(tx: Tx, value: Readonly<Record<string, string>>): Promise<{ readonly reference: string }>;
}
export interface InboundHandlerRegistry {
  register(handler: InboundHandler): void;
}
export const INBOUND_HANDLERS = Symbol('INBOUND_HANDLERS');
