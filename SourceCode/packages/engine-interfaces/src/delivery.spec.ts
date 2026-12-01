import { describe, expect, it } from 'vitest';
import {
  afterFailure,
  backoffMs,
  canReplay,
  CircuitBreaker,
  healthOf,
  idempotencyKey,
  nextWindow,
} from './delivery.js';

const policy = { maxAttempts: 4, baseDelayMs: 1_000, maxDelayMs: 5_000 };
const now = new Date('2026-11-01T12:00:00.000Z');

describe('delivery policy (increment 166)', () => {
  it('one idempotency key per adapter and source event', () => {
    expect(idempotencyKey('afcars-file', 'SYN-EVENT-1')).toBe('afcars-file:SYN-EVENT-1');
    expect(idempotencyKey('afcars-file', 'SYN-EVENT-1')).toBe(idempotencyKey('afcars-file', 'SYN-EVENT-1'));
    expect(idempotencyKey('other', 'SYN-EVENT-1')).not.toBe(idempotencyKey('afcars-file', 'SYN-EVENT-1'));
  });

  it('backs off by doubling from the base and caps at the maximum', () => {
    expect([1, 2, 3, 4, 5].map((n) => backoffMs(n, policy))).toEqual([1_000, 2_000, 4_000, 5_000, 5_000]);
    expect(backoffMs(0, policy)).toBe(1_000);
  });

  it('retries a transient failure until the last attempt, then dead-letters with the reason', () => {
    const first = afterFailure(1, false, 'Error: timeout', policy, now);
    expect(first).toEqual({ status: 'retrying', nextAttemptAt: new Date(now.getTime() + 1_000) });
    const third = afterFailure(3, false, 'Error: timeout', policy, now);
    expect(third).toEqual({ status: 'retrying', nextAttemptAt: new Date(now.getTime() + 4_000) });
    expect(afterFailure(4, false, 'Error: timeout', policy, now)).toEqual({
      status: 'dead-lettered',
      reason: 'Failed 4 attempts; last: Error: timeout',
    });
  });

  it('dead-letters a permanent failure at once', () => {
    expect(afterFailure(1, true, 'PermanentDeliveryError: refused', policy, now)).toEqual({
      status: 'dead-lettered',
      reason: 'Refused: PermanentDeliveryError: refused',
    });
  });

  it('replays only a dead-lettered message', () => {
    expect(canReplay('dead-lettered')).toBe(true);
    for (const s of ['pending', 'sending', 'retrying', 'delivered', 'rejected', 'handed-off'])
      expect(canReplay(s)).toBe(false);
  });

  it('holds a scheduled message until the next window', () => {
    expect(nextWindow(new Date('2026-11-01T12:07:00.000Z'), 15).toISOString()).toBe(
      '2026-11-01T12:15:00.000Z',
    );
    expect(nextWindow(new Date('2026-11-01T12:15:00.000Z'), 15).toISOString()).toBe(
      '2026-11-01T12:15:00.000Z',
    );
  });

  it('opens the circuit after consecutive failures and closes on a success', () => {
    const breaker = new CircuitBreaker(2);
    breaker.record('a', false);
    expect(breaker.open('a')).toBe(false);
    breaker.record('a', false);
    expect(breaker.open('a')).toBe(true);
    breaker.record('a', true);
    expect(breaker.open('a')).toBe(false);
    expect(breaker.open('b')).toBe(false);
  });

  it('reports health as on the interface monitor', () => {
    expect(healthOf(false, { retrying: 0, deadLettered: 3 })).toBe('Disabled');
    expect(healthOf(true, { retrying: 0, deadLettered: 1 })).toBe('Failed');
    expect(healthOf(true, { retrying: 2, deadLettered: 0 })).toBe('Degraded');
    expect(healthOf(true, { retrying: 0, deadLettered: 0 })).toBe('Healthy');
  });
});
