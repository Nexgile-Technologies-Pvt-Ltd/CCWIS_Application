import type { RetryPolicy } from './contract.js';

/**
 * Delivery policy (increment 166; engineering-standard §6.7, §6.9): idempotent sends keyed by the
 * message, retries with doubling back-off, dead-letter with a reason, replay by an administrator.
 */
export const MESSAGE_STATUSES = [
  'pending',
  'sending',
  'retrying',
  'delivered',
  'dead-lettered',
  'rejected',
  'handed-off',
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** The lease a claimed message holds while it is being sent outside any transaction. */
export const SEND_LEASE_MS = 5 * 60_000;

/** The idempotency key of an outbound message: one message per adapter per source event. */
export const idempotencyKey = (adapterId: string, eventId: string): string => `${adapterId}:${eventId}`;

/** Delay before the next attempt after `attempts` failed attempts: doubling from the base, capped. */
export function backoffMs(attempts: number, policy: RetryPolicy): number {
  return Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** Math.max(0, attempts - 1));
}

export type FailureOutcome =
  | { readonly status: 'retrying'; readonly nextAttemptAt: Date }
  | { readonly status: 'dead-lettered'; readonly reason: string };

/**
 * What happens after a failed attempt. `attempts` counts the attempts of this cycle (since the
 * message was routed or last replayed), including this one. A permanent failure dead-letters at
 * once; a transient one retries until the policy's last attempt.
 */
export function afterFailure(
  attempts: number,
  permanent: boolean,
  error: string,
  policy: RetryPolicy,
  now: Date,
): FailureOutcome {
  if (permanent) return { status: 'dead-lettered', reason: `Refused: ${error}` };
  if (attempts >= policy.maxAttempts)
    return { status: 'dead-lettered', reason: `Failed ${attempts} attempts; last: ${error}` };
  return { status: 'retrying', nextAttemptAt: new Date(now.getTime() + backoffMs(attempts, policy)) };
}

/** Only a dead-lettered message is replayed; a delivered one is never sent twice by replay. */
export const canReplay = (status: string): boolean => status === 'dead-lettered';

/**
 * A scheduled configuration holds its messages until the next window: every `everyMinutes`
 * minutes from midnight UTC (Q166-4: calendar schedules in the agency time zone are open).
 */
export function nextWindow(now: Date, everyMinutes: number): Date {
  const step = Math.max(1, Math.floor(everyMinutes)) * 60_000;
  return new Date(Math.ceil(now.getTime() / step) * step);
}

/**
 * Circuit breaker for one tick: after `threshold` consecutive transient failures of an adapter's
 * endpoint, its remaining messages wait for the next tick instead of hammering the partner.
 */
export class CircuitBreaker {
  private readonly failures = new Map<string, number>();
  constructor(private readonly threshold = 3) {}

  open(key: string): boolean {
    return (this.failures.get(key) ?? 0) >= this.threshold;
  }

  record(key: string, ok: boolean): void {
    this.failures.set(key, ok ? 0 : (this.failures.get(key) ?? 0) + 1);
  }
}

/** Health on the monitor (model2 `admin-interface-monitor` statuses). */
export type AdapterHealth = 'Healthy' | 'Degraded' | 'Failed' | 'Disabled';
export function healthOf(
  enabled: boolean,
  counts: { readonly retrying: number; readonly deadLettered: number },
): AdapterHealth {
  if (!enabled) return 'Disabled';
  if (counts.deadLettered > 0) return 'Failed';
  return counts.retrying > 0 ? 'Degraded' : 'Healthy';
}

/** Error text kept on a message or attempt: the error's name and message, never the payload. */
export function errorText(err: unknown): string {
  return (err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error').slice(0, 500);
}
