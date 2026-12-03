import type { FakeApproval, FakeState, FakeUser } from './state';

/**
 * Hooks the features register at load time (fake-server/src/features/*). Kept apart from server.ts so
 * a feature can call them while server.ts is still loading its features.
 */
export interface FakeResponse {
  status: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array | object;
  /** Simulate a lost response or no network: the connection is dropped. */
  drop?: boolean;
}

/** What a decision does to the item itself (an assessment approved or returned...). Features register their kinds. */
export type ApprovalKindHandler = (
  state: FakeState,
  row: FakeApproval,
  decision: 'approve' | 'return',
  note: string | null,
  user: FakeUser,
  now: number,
) => unknown;
export const approvalKinds = new Map<string, ApprovalKindHandler>();

/** Runs before every API request: time-based server behaviour (overdue check-outs, timers...). */
export type TickHandler = (state: FakeState, now: number) => void;
export const ticks: TickHandler[] = [];
export function registerTick(handler: TickHandler): void {
  ticks.push(handler);
}

/** A feature's own test switches under /__fake/<prefix>/...; return undefined to pass. */
export type AdminHandler = (state: FakeState, req: { method: string; sub: string; body: Record<string, unknown> }, now: number) => FakeResponse | undefined;
export const adminHandlers: AdminHandler[] = [];
export function registerAdmin(handler: AdminHandler): void {
  adminHandlers.push(handler);
}
export function registerApprovalKind(kind: string, handler: ApprovalKindHandler): void {
  approvalKinds.set(kind, handler);
}
