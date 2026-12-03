import type { Sql } from '../db/driver';
import type { OutboxItem } from '../db/repos/outbox';
import type { CommandResult, CommandType } from '../api/types';

/**
 * What happens on the device when CCWIS answers a command. Each feature registers the handlers for
 * its own command types (contacts, files, assessments, body diagrams, safety...), so the sync engine
 * stays generic and features stay in their own folders. Handlers run inside the transaction that
 * records the outcome in the outbox.
 */
export interface CommandHandler {
  /** applied or duplicate: store CCWIS's id, number and version. */
  onApplied?(tx: Sql, item: OutboxItem, result: CommandResult, now: string): Promise<void>;
  /** rejected, forbidden, not-found, conflict, access-lost: the item needs the worker. */
  onAttention?(tx: Sql, item: OutboxItem, result: CommandResult, now: string): Promise<void>;
}

export type HandlerRegistry = Map<CommandType, CommandHandler>;

export function createRegistry(): HandlerRegistry {
  return new Map();
}

export function register(registry: HandlerRegistry, types: CommandType | readonly CommandType[], handler: CommandHandler): void {
  for (const t of Array.isArray(types) ? types : [types]) {
    const existing = registry.get(t as CommandType);
    registry.set(t as CommandType, existing ? merge(existing, handler) : handler);
  }
}

function merge(a: CommandHandler, b: CommandHandler): CommandHandler {
  return {
    async onApplied(tx, item, result, now) {
      await a.onApplied?.(tx, item, result, now);
      await b.onApplied?.(tx, item, result, now);
    },
    async onAttention(tx, item, result, now) {
      await a.onAttention?.(tx, item, result, now);
      await b.onAttention?.(tx, item, result, now);
    },
  };
}
