import type { StandInApproval, StandInState, StandInUser } from './state';

/**
 * Hooks the features register at load time (test/stand-in-ccwis/src/features/*). Kept apart from server.ts so
 * a feature can call them while server.ts is still loading its features.
 */
export interface StandInResponse {
  status: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array | object;
  /** Simulate a lost response or no network: the connection is dropped. */
  drop?: boolean;
}

/** What a decision does to the item itself (an assessment approved or returned...). Features register their kinds. */
export type ApprovalKindHandler = (
  state: StandInState,
  row: StandInApproval,
  decision: 'approve' | 'return',
  note: string | null,
  user: StandInUser,
  now: number,
) => unknown;
export const approvalKinds = new Map<string, ApprovalKindHandler>();

/** Runs before every API request: time-based server behaviour (overdue check-outs, timers...). */
export type TickHandler = (state: StandInState, now: number) => void;
export const ticks: TickHandler[] = [];
export function registerTick(handler: TickHandler): void {
  ticks.push(handler);
}

/** A feature's own test switches under /__stand-in/<prefix>/...; return undefined to pass. */
export type AdminHandler = (state: StandInState, req: { method: string; sub: string; body: Record<string, unknown> }, now: number) => StandInResponse | undefined;
export const adminHandlers: AdminHandler[] = [];
export function registerAdmin(handler: AdminHandler): void {
  adminHandlers.push(handler);
}
export function registerApprovalKind(kind: string, handler: ApprovalKindHandler): void {
  approvalKinds.set(kind, handler);
}

/**
 * An existing CCWIS route the app calls online, outside the mobile module (for example the documents
 * list and download, API contract §13). Runs after the user is authenticated; return undefined to pass.
 */
export interface RouteRequest {
  method: string;
  /** The path under /api/v1, for example "/documents". */
  path: string;
  query: URLSearchParams;
  user: StandInUser;
  origin: string;
  correlationId: string;
}
export type RouteHandler = (state: StandInState, req: RouteRequest, now: number) => StandInResponse | undefined;
export const routeHandlers: RouteHandler[] = [];
export function registerRoute(handler: RouteHandler): void {
  routeHandlers.push(handler);
}

/** A path outside the API with no bearer token, such as a presigned download URL ("/__download/"). */
export type RawHandler = (state: StandInState, req: { method: string; url: URL; headers: Record<string, string> }, now: number) => StandInResponse;
export const rawHandlers = new Map<string, RawHandler>();
export function registerRaw(prefix: string, handler: RawHandler): void {
  rawHandlers.set(prefix, handler);
}

/** Bytes PUT to presigned upload URLs, by document id. Memory only: not saved with the state. */
export const uploadedBytes = new Map<string, Uint8Array>();
/** C7: the parts of uploads in parts, by document and part number. */
export const uploadedParts = new Map<string, Map<number, Uint8Array>>();
