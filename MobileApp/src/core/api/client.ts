import type {
  ApiErrorBody,
  ApprovalRow,
  BootstrapResponse,
  BriefcaseCase,
  BriefcaseResponse,
  CaseKind,
  ChangesRequest,
  ChangesResponse,
  CommandEnvelope,
  CommandsResponse,
  DeviceRegistration,
  SearchHit,
} from './types';

/**
 * Transport (Spec, tech §4.2; Project Documentation §6.1): HTTPS to the CCWIS mobile module with
 * Bearer token, x-correlation-id and x-device-id on every request, a timeout, and one token refresh
 * on 401. Tokens never go in URLs or logs (MOB-SEC-07).
 */
export type FailureKind = 'network' | 'timeout' | 'http';

export class TransportError extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly status: number | null,
    readonly body: ApiErrorBody | null,
    readonly correlationId: string,
    message: string,
  ) {
    super(message);
    this.name = 'TransportError';
  }
  get unreachable(): boolean {
    return this.kind !== 'http';
  }
  get code(): string | null {
    return this.body?.code ?? (this.status ? `HTTP_${this.status}` : null);
  }
}

export interface TransportDeps {
  baseUrl: string;
  fetch: typeof fetch;
  /** The current access token (memory only), or null when signed out. */
  accessToken(): string | null;
  /** Refreshes the access token once; false when the worker must sign in again. */
  refresh(): Promise<boolean>;
  deviceId(): string;
  newCorrelationId(): string;
  timeoutMs(): number;
}

interface RequestOptions {
  body?: unknown;
  timeoutMs?: number;
  ifMatch?: number;
  /** Do not try a token refresh on 401 (the refresh call itself, the probe). */
  noRefresh?: boolean;
}

export class MobileApi {
  constructor(private readonly deps: TransportDeps) {}

  async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const first = await this.once<T>(method, path, opts);
    if (first.ok) return first.value;
    if (first.error.status === 401 && !opts.noRefresh && (await this.deps.refresh())) {
      const second = await this.once<T>(method, path, opts);
      if (second.ok) return second.value;
      throw second.error;
    }
    throw first.error;
  }

  private async once<T>(
    method: string,
    path: string,
    opts: RequestOptions,
  ): Promise<{ ok: true; value: T } | { ok: false; error: TransportError }> {
    const correlationId = this.deps.newCorrelationId();
    const headers: Record<string, string> = {
      accept: 'application/json',
      'x-correlation-id': correlationId,
      'x-device-id': this.deps.deviceId(),
    };
    const token = this.deps.accessToken();
    if (token) headers.authorization = `Bearer ${token}`;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (opts.ifMatch !== undefined) headers['if-match'] = String(opts.ifMatch);
    const controller = new AbortController();
    const timeout = opts.timeoutMs ?? this.deps.timeoutMs();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
    let res: Response;
    try {
      res = await this.deps.fetch(`${this.deps.baseUrl}${path}`, {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timer);
      const kind: FailureKind = timedOut ? 'timeout' : 'network';
      return { ok: false, error: new TransportError(kind, null, null, correlationId, `${method} ${path}: ${kind}`) };
    }
    try {
      const text = await res.text();
      clearTimeout(timer);
      const json = text ? safeJson(text) : null;
      if (res.ok) return { ok: true, value: json as T };
      const body = isErrorBody(json) ? json : null;
      return {
        ok: false,
        error: new TransportError('http', res.status, body, body?.correlationId ?? correlationId, `${method} ${path}: HTTP ${res.status}`),
      };
    } catch {
      clearTimeout(timer);
      const kind: FailureKind = timedOut ? 'timeout' : 'network';
      return { ok: false, error: new TransportError(kind, null, null, correlationId, `${method} ${path}: ${kind}`) };
    }
  }

  ping(timeoutMs: number) {
    return this.request<{ serverTime: string }>('GET', '/mobile/ping', { timeoutMs });
  }
  bootstrap() {
    return this.request<BootstrapResponse>('GET', '/mobile/bootstrap');
  }
  briefcase() {
    return this.request<BriefcaseResponse>('GET', '/mobile/briefcase');
  }
  changes(body: ChangesRequest) {
    return this.request<ChangesResponse>('POST', '/mobile/changes', { body });
  }
  commands(commands: readonly CommandEnvelope[]) {
    return this.request<CommandsResponse>('POST', '/mobile/commands', { body: { commands } });
  }
  freshUploadUrl(documentId: string) {
    return this.request<{ uploadUrl: string; expiresInSeconds: number }>(
      'POST',
      `/mobile/files/${encodeURIComponent(documentId)}/upload-url`,
      { body: {} },
    );
  }
  /** C7 (MOB-ATT-06): starts or resumes an upload in parts; `uploaded` names the parts CCWIS holds. */
  startMultipart(documentId: string) {
    return this.request<{ partBytes: number; partCount: number; uploaded: number[] }>(
      'POST',
      `/mobile/files/${encodeURIComponent(documentId)}/multipart`,
      { body: {} },
    );
  }
  /** C7: signed URLs for up to 20 parts of an upload in parts. */
  partUrls(documentId: string, partNumbers: readonly number[]) {
    return this.request<{ urls: { partNumber: number; url: string }[]; expiresInSeconds: number }>(
      'POST',
      `/mobile/files/${encodeURIComponent(documentId)}/multipart/urls`,
      { body: { partNumbers } },
    );
  }
  /**
   * C19 (MOB-GEO-03): a map of these homes (pins from the briefcase), drawn by CCWIS's address
   * provider. `available` is false when the agency has not turned it on or it cannot answer now.
   */
  map(body: { width: number; height: number; pins: readonly { latitude: number; longitude: number; label: string }[] }) {
    return this.request<{ available: boolean; contentType?: string; base64?: string; attribution?: string }>('POST', '/mobile/map', { body });
  }
  registerDevice(body: DeviceRegistration) {
    return this.request<{ deviceId: string; status: 'active' | 'revoked' | 'wipe' }>('POST', '/mobile/devices', { body });
  }
  /** Proposed in API contract §3 for MOB-BRF-02. */
  addToBriefcase(kind: CaseKind, id: string) {
    return this.request<BriefcaseCase>('POST', `/mobile/briefcase/cases/${kind}/${encodeURIComponent(id)}`, { body: {} });
  }
  removeFromBriefcase(kind: CaseKind, id: string) {
    return this.request<void>('DELETE', `/mobile/briefcase/cases/${kind}/${encodeURIComponent(id)}`);
  }
  /** Approval decisions are online calls, never queued (API contract §8.2; MOB-APPR-02). */
  decideApproval(row: Pick<ApprovalRow, 'id' | 'version'>, decision: 'approve' | 'return', note?: string) {
    return this.request<ApprovalRow>('POST', `/work/approvals/${encodeURIComponent(row.id)}/decide`, {
      ifMatch: row.version,
      body: { decision, ...(note ? { note } : {}) },
    });
  }
  /** MOB-CASE-03: search all of CCWIS when online, within the worker's permissions. */
  search(q: string) {
    return this.request<{ hits: SearchHit[]; available: boolean }>('GET', `/search?q=${encodeURIComponent(q)}`);
  }

  /**
   * PUT the bytes to a presigned upload URL, with the declared type and exact size (Spec, tech §6.6).
   * A part of an upload in parts (C7) has no type of its own: `contentType` null sends none.
   */
  async upload(url: string, bytes: Uint8Array, contentType: string | null, timeoutMs: number): Promise<{ ok: boolean; status: number | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await this.deps.fetch(url, {
        method: 'PUT',
        headers: { ...(contentType ? { 'content-type': contentType } : {}), 'content-length': String(bytes.byteLength) },
        body: bytes as unknown as BodyInit,
        signal: controller.signal,
      });
      return { ok: res.ok, status: res.status };
    } catch {
      return { ok: false, status: null };
    } finally {
      clearTimeout(timer);
    }
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isErrorBody(v: unknown): v is ApiErrorBody {
  return !!v && typeof v === 'object' && typeof (v as ApiErrorBody).code === 'string' && typeof (v as ApiErrorBody).message === 'string';
}
