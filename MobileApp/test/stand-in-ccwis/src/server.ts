import { createHash } from 'node:crypto';
import type { CaseKind, ChangesRequest, CommandEnvelope, CommandResult, ReferenceTable } from '../../../src/core/api/types';
import { CORRELATION_RE } from '../../../src/core/util/ids';
import { toZonedIso } from '../../../src/core/util/time';
// Hooks first, so a feature can register while it loads (features may import them from here or ./hooks).
/* eslint-disable import/first */
export {
  registerAdmin,
  registerApprovalKind,
  registerTick,
  type AdminHandler,
  type ApprovalKindHandler,
  type StandInResponse,
  type TickHandler,
} from './hooks';
import { adminHandlers, approvalKinds, rawHandlers, routeHandlers, ticks, uploadedBytes, uploadedParts, type StandInResponse } from './hooks';
import './features';
import { handlers, runCommand, uploadUrl, randomUuid, type CommandContext } from './commands';
import * as oidc from './oidc';
import { seedState } from './seed';
import { DEFAULT_SWITCHES, type StandInDocument, type StandInState, type StandInUser } from './state';

/** C19: the stand-in's map picture, one white pixel. */
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

/** C7: each part of an upload in parts but the last (CCWIS: documents/internal/document-multipart.ts). */
const PART_BYTES = 5 * 1024 * 1024;
import {
  approvalsFor,
  caseContacts,
  caseView,
  contactView,
  findCase,
  inBriefcase,
  mayRead,
  notificationsFor,
} from './views';

/**
 * The stand-in CCWIS for the app's automated tests only (API contract §12): the app itself is run
 * against the CCWIS API (SourceCode, module `mobile`). One request handler, used two ways: over HTTP
 * by the end-to-end tests' process (main.ts), and in process as a `fetch` for the other tests.
 */
export interface StandInRequest {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: Uint8Array;
}

export interface StandInServerOptions {
  state?: StandInState;
  now?: () => number;
  /** Called after any change, so main.ts can save the state. */
  onChange?: () => void;
}

const API = '/api/v1';

const MAX_COMMANDS = 25;
const MAX_BATCH_BYTES = 1024 * 1024;

const json = (status: number, body: object, headers: Record<string, string> = {}): StandInResponse => ({ status, body, headers });

function errorResponse(status: number, code: string, message: string, correlationId: string, details: object[] = []): StandInResponse {
  return json(status, { code, message, details, correlationId });
}

const text = (b: Uint8Array) => new TextDecoder().decode(b);

export class StandInServer {
  state: StandInState;
  private readonly hostNow: () => number;
  private readonly onChange: () => void;

  constructor(opts: StandInServerOptions = {}) {
    this.hostNow = opts.now ?? (() => Date.now());
    this.state = opts.state ?? seedState(this.hostNow());
    this.state.switches = { ...DEFAULT_SWITCHES, ...this.state.switches };
    this.onChange = opts.onChange ?? (() => {});
  }

  /** Server time: the host clock plus the test switch's offset. */
  now(): number {
    return this.hostNow() + this.state.switches.clockOffsetMs;
  }

  user(username: string): StandInUser {
    const u = this.state.users.find((x) => x.username === username);
    if (!u) throw new Error(`No user ${username}`);
    return u;
  }

  /** Issues tokens without the browser step (tests). */
  signIn(username: string, origin = 'http://stand-in.ccwis.test'): { access_token: string; refresh_token: string } {
    const verifier = 'v'.repeat(43);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const params = new URLSearchParams({
      client_id: oidc.CLIENT_ID,
      redirect_uri: 'ccwisfield://auth/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      username,
      password: oidc.DEV_PASSWORD,
    });
    const a = oidc.authorize(this.state, params, this.now());
    const code = new URL(a.location!).searchParams.get('code')!;
    const t = oidc.token(
      this.state,
      new URLSearchParams({ grant_type: 'authorization_code', client_id: oidc.CLIENT_ID, code, code_verifier: verifier, redirect_uri: 'ccwisfield://auth/callback' }),
      origin,
      this.now(),
    );
    return t.body as { access_token: string; refresh_token: string };
  }

  /** A `fetch` for tests: same handler, no sockets. A dropped response throws like a lost network. */
  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const headers: Record<string, string> = {};
    new Headers(init.headers ?? {}).forEach((v, k) => (headers[k.toLowerCase()] = v));
    let body: Uint8Array = new Uint8Array();
    if (typeof init.body === 'string') body = new TextEncoder().encode(init.body);
    else if (init.body instanceof Uint8Array) body = init.body;
    else if (init.body instanceof ArrayBuffer) body = new Uint8Array(init.body);
    else if (init.body instanceof URLSearchParams) body = new TextEncoder().encode(init.body.toString());
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const res = await this.handle({ method: (init.method ?? 'GET').toUpperCase(), url, headers, body });
    if (res.drop) throw new TypeError('Network request failed');
    const payload =
      res.body === undefined
        ? null
        : typeof res.body === 'string'
          ? res.body
          : res.body instanceof Uint8Array
            ? res.body
            : JSON.stringify(res.body);
    const h = new Headers(res.headers ?? {});
    if (res.body !== undefined && !(typeof res.body === 'string') && !(res.body instanceof Uint8Array)) h.set('content-type', 'application/json');
    return new Response(res.status === 204 || res.status === 302 ? null : (payload as BodyInit | null), { status: res.status, headers: h });
  };

  async handle(req: StandInRequest): Promise<StandInResponse> {
    const correlationId = CORRELATION_RE.test(req.headers['x-correlation-id'] ?? '') ? req.headers['x-correlation-id']! : randomUuid();
    const path = req.url.pathname;
    try {
      if (path === '/__stand-in/devices' && req.method === 'GET') return await this.waitForDevices(req);
      if (path === '/__stand-in/switches' && req.method === 'GET' && req.url.searchParams.has('waitMs')) return await this.waitForSwitches(req);
      if (path === '/__stand-in/audit' && req.method === 'GET' && req.url.searchParams.has('waitMs')) return await this.waitForAudit(req);
      if (path.startsWith('/__stand-in')) return this.withChange(this.admin(req, path.slice('/__stand-in'.length)));
      const sw = this.state.switches;
      if (sw.offline) return { status: 0, drop: true };
      if (sw.latencyMs > 0) await new Promise((r) => setTimeout(r, sw.latencyMs));
      if (path.startsWith(oidc.REALM_PATH)) return this.withChange(this.oidc(req, path.slice(oidc.REALM_PATH.length)));
      if (path.startsWith('/__upload/')) return this.withChange(this.upload(req, path.slice('/__upload/'.length)));
      for (const [prefix, raw] of rawHandlers) if (path.startsWith(prefix)) return raw(this.state, req, this.now());
      if (path.startsWith(API + '/')) {
        const res = this.api(req, path.slice(API.length), correlationId);
        const out = this.withChange(res);
        out.headers = { ...(out.headers ?? {}), 'x-correlation-id': correlationId };
        return out;
      }
      if (path === '/' || path === '/__stand-in') return { status: 200, headers: { 'content-type': 'text/plain' }, body: 'Stand-in CCWIS for the mobile app tests (test/stand-in-ccwis).' };
      return errorResponse(404, 'NOT_FOUND', 'Not found.', correlationId);
    } catch (e) {
      return errorResponse(500, 'INTERNAL', 'Something went wrong. Quote the reference to support.', correlationId, [
        { code: 'INTERNAL', message: String(e) },
      ]);
    }
  }

  private withChange(r: StandInResponse): StandInResponse {
    this.onChange();
    return r;
  }

  private origin(req: StandInRequest): string {
    const host = req.headers['host'] ?? req.url.host;
    return `${req.url.protocol}//${host}`;
  }

  // ----- OIDC ----------------------------------------------------------------------------------------

  private oidc(req: StandInRequest, sub: string): StandInResponse {
    const origin = this.origin(req);
    if (sub === '/.well-known/openid-configuration') return json(200, oidc.discovery(origin));
    if (sub === '/protocol/openid-connect/auth') {
      if (req.method === 'GET')
        return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: oidc.loginPage(req.url.searchParams, this.state.users) };
      const params = new URLSearchParams(text(req.body));
      const out = oidc.authorize(this.state, params, this.now());
      if (out.location) return { status: 302, headers: { location: out.location } };
      return { status: out.status, headers: { 'content-type': 'text/html; charset=utf-8' }, body: out.html ?? '' };
    }
    if (sub === '/protocol/openid-connect/token' && req.method === 'POST') {
      oidc.pruneTokens(this.state, this.now());
      const out = oidc.token(this.state, new URLSearchParams(text(req.body)), origin, this.now());
      return json(out.status, out.body);
    }
    if (sub === '/protocol/openid-connect/revoke' && req.method === 'POST') {
      oidc.revoke(this.state, new URLSearchParams(text(req.body)));
      return { status: 200 };
    }
    if (sub === '/protocol/openid-connect/logout') {
      const back = req.url.searchParams.get('post_logout_redirect_uri');
      return back ? { status: 302, headers: { location: back } } : { status: 200, headers: { 'content-type': 'text/plain' }, body: 'Signed out.' };
    }
    if (sub === '/protocol/openid-connect/certs') return json(200, { keys: [] });
    return json(404, { error: 'not_found' });
  }

  // ----- presigned upload emulation (API contract §9) --------------------------------------------------

  private upload(req: StandInRequest, rest: string): StandInResponse {
    if (req.method !== 'PUT') return { status: 405 };
    const [documentId = '', kind, n] = rest.split('/');
    const doc = this.state.documents[documentId];
    if (!doc || req.url.searchParams.get('token') !== doc.uploadToken || !doc.uploadToken)
      return { status: 403, headers: { 'content-type': 'text/plain' }, body: 'Upload URL not valid.' };
    if (Date.parse(doc.uploadExpiresAt) < this.now()) return { status: 403, headers: { 'content-type': 'text/plain' }, body: 'Upload URL expired.' };
    if (kind === 'part') return this.uploadPart(req, doc, Number(n));
    const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim();
    if (type !== doc.contentType) return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'Content type differs from the one declared.' };
    if (req.body.length !== doc.sizeBytes) return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'Size differs from the one declared.' };
    uploadedBytes.set(documentId, req.body);
    doc.uploaded = {
      sha256: createHash('sha256').update(req.body).digest('hex'),
      sizeBytes: req.body.length,
      at: new Date(this.now()).toISOString(),
    };
    return { status: 200 };
  }

  /** C7: one part of an upload in parts; each but the last is partBytes long. */
  private uploadPart(req: StandInRequest, doc: StandInDocument, partNumber: number): StandInResponse {
    const mp = doc.multipart;
    if (!mp || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > mp.partCount)
      return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'Not a part of this upload.' };
    const expected = partNumber < mp.partCount ? mp.partBytes : doc.sizeBytes - mp.partBytes * (mp.partCount - 1);
    if (req.body.length !== expected) return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'Size differs from the part.' };
    const parts = uploadedParts.get(doc.id) ?? new Map<number, Uint8Array>();
    parts.set(partNumber, req.body);
    uploadedParts.set(doc.id, parts);
    return { status: 200 };
  }

  // ----- the mobile API (API contract §3–§10) ----------------------------------------------------------

  private api(req: StandInRequest, path: string, correlationId: string): StandInResponse {
    const auth = req.headers['authorization'] ?? '';
    const user = oidc.userForAccessToken(this.state, auth.startsWith('Bearer ') ? auth.slice(7) : null, this.now());
    if (!user) return errorResponse(401, 'UNAUTHENTICATED', 'Sign in again.', correlationId);
    if (user.permissions['mobile.app.use'] !== 'use')
      return errorResponse(403, 'FORBIDDEN', 'You do not have permission to use the mobile app.', correlationId);
    const deviceId = req.headers['x-device-id'] ?? null;
    if (deviceId && this.state.devices[deviceId]) this.state.devices[deviceId]!.lastSeenAt = new Date(this.now()).toISOString();
    for (const tick of ticks) tick(this.state, this.now());
    let body: unknown = undefined;
    if (req.body.length) {
      try {
        body = JSON.parse(text(req.body));
      } catch {
        return errorResponse(422, 'VALIDATION_FAILED', 'The request body is not JSON.', correlationId);
      }
    }
    const now = this.now();
    const tz = this.state.timeZone;
    const m = (re: RegExp) => path.match(re);
    const ctx: CommandContext = { state: this.state, user, deviceId, correlationId, now, origin: this.origin(req) };

    if (req.method === 'GET' && path === '/mobile/ping') return json(200, { serverTime: toZonedIso(now, tz) });

    if (req.method === 'GET' && path === '/mobile/bootstrap') {
      const device = deviceId ? this.state.devices[deviceId] : undefined;
      return json(200, {
        session: {
          userId: user.id,
          displayName: user.displayName,
          agencyName: this.state.agencyName,
          roles: user.roles,
          permissions: user.permissions,
          timeZone: tz,
        },
        settings: this.state.settings,
        minimumAppVersion: this.state.minimumAppVersion,
        referenceData: this.state.referenceData.map((t) => ({ key: t.key, version: t.version })),
        device: { status: device?.status ?? 'active' },
        conflictRules: this.state.conflictRules,
      });
    }

    if (req.method === 'GET' && path === '/mobile/briefcase') {
      const cases = this.state.cases.filter((c) => inBriefcase(c, user.id)).map((c) => caseView(this.state, c, user.id, now));
      return json(200, {
        asOf: new Date(now).toISOString(),
        cases,
        approvals: approvalsFor(this.state, user.id),
        notifications: notificationsFor(this.state, user.id),
        referenceData: this.state.referenceData,
        forms: this.state.forms,
      });
    }

    if (req.method === 'POST' && path === '/mobile/changes') return json(200, this.changes(user, body as ChangesRequest, now));

    if (req.method === 'POST' && path === '/mobile/commands') {
      const commands = (body as { commands?: CommandEnvelope[] } | undefined)?.commands;
      if (!Array.isArray(commands)) return errorResponse(422, 'VALIDATION_FAILED', 'Send { commands: [...] }.', correlationId);
      if (commands.length > Math.min(MAX_COMMANDS, this.state.switches.maxCommandsPerRequest) || req.body.length > MAX_BATCH_BYTES)
        return errorResponse(413, 'PAYLOAD_TOO_LARGE', 'Send at most 25 commands or 1 MB per request.', correlationId);
      const results: CommandResult[] = commands.map((env) => runCommand(ctx, env));
      if (this.state.switches.loseResponses > 0) {
        this.state.switches.loseResponses -= 1;
        return { status: 0, drop: true };
      }
      return json(200, { results });
    }

    let hit = m(/^\/mobile\/files\/([0-9a-f-]{36})\/upload-url$/);
    if (req.method === 'POST' && hit) {
      const doc = this.state.documents[hit[1]!];
      if (!doc || doc.userId !== user.id) return errorResponse(404, 'NOT_FOUND', 'Document not found.', correlationId);
      if (doc.complete) return errorResponse(422, 'VALIDATION_FAILED', 'The upload is already complete.', correlationId);
      return json(200, uploadUrl(ctx, doc.id));
    }

    // C19 (MOB-GEO-03): CCWIS draws the map with its address provider; the stand-in answers a 1x1 PNG.
    if (req.method === 'POST' && path === '/mobile/map') {
      const pins = (body as { pins?: unknown } | undefined)?.pins;
      if (!Array.isArray(pins) || !pins.length || pins.length > 50)
        return errorResponse(422, 'VALIDATION_FAILED', 'Send 1 to 50 pins.', correlationId);
      return json(200, { available: true, contentType: 'image/png', base64: ONE_PIXEL_PNG, attribution: 'Stand-in map for the tests' });
    }

    // C7 (MOB-ATT-06): an upload in parts, as CCWIS's document-multipart.ts (parts of 5 MiB).
    hit = m(/^\/mobile\/files\/([0-9a-f-]{36})\/multipart(\/urls)?$/);
    if (req.method === 'POST' && hit) {
      const doc = this.state.documents[hit[1]!];
      if (!doc || doc.userId !== user.id) return errorResponse(404, 'NOT_FOUND', 'Document not found.', correlationId);
      if (doc.complete) return errorResponse(422, 'VALIDATION_FAILED', 'This upload is already complete.', correlationId);
      if (!hit[2]) {
        doc.multipart ??= { partBytes: PART_BYTES, partCount: Math.max(1, Math.ceil(doc.sizeBytes / PART_BYTES)) };
        const count = doc.multipart.partCount;
        const held = [...(uploadedParts.get(doc.id)?.keys() ?? [])].filter((n) => n <= count).sort((x, y) => x - y);
        return json(200, { ...doc.multipart, uploaded: held });
      }
      const mp = doc.multipart;
      if (!mp) return errorResponse(422, 'VALIDATION_FAILED', 'Start the upload in parts first.', correlationId);
      const nums = (body as { partNumbers?: unknown } | undefined)?.partNumbers;
      if (!Array.isArray(nums) || !nums.length || nums.length > 20 || nums.some((n) => !Number.isInteger(n) || n < 1 || n > mp.partCount))
        return errorResponse(422, 'VALIDATION_FAILED', `Name 1 to 20 parts between 1 and ${mp.partCount}.`, correlationId);
      const { expiresInSeconds } = uploadUrl(ctx, doc.id);
      const urls = (nums as number[]).map((n) => ({ partNumber: n, url: `${ctx.origin}/__upload/${doc.id}/part/${n}?token=${doc.uploadToken}` }));
      return json(200, { urls, expiresInSeconds });
    }

    if (req.method === 'POST' && path === '/mobile/devices') {
      if (this.state.switches.failDeviceRegistrations > 0) {
        this.state.switches.failDeviceRegistrations -= 1;
        return errorResponse(500, 'INTERNAL', 'Something went wrong. Quote the reference to support.', correlationId);
      }
      const d = body as Record<string, unknown> | undefined;
      if (!d || typeof d['deviceId'] !== 'string' || !['ios', 'android'].includes(String(d['platform'])))
        return errorResponse(422, 'VALIDATION_FAILED', 'Send the device id and platform.', correlationId);
      const id = d['deviceId'] as string;
      const prev = this.state.devices[id];
      const at = new Date(now).toISOString();
      this.state.devices[id] = {
        deviceId: id,
        userId: user.id,
        platform: String(d['platform']),
        osVersion: String(d['osVersion'] ?? ''),
        appVersion: String(d['appVersion'] ?? ''),
        model: (d['model'] as string | null) ?? null,
        mdmId: (d['mdmId'] as string | null) ?? null,
        pushToken: (d['pushToken'] as string | null) ?? null,
        posture: d['posture'] ?? null,
        status: prev?.status ?? 'active',
        pendingCount: typeof d['pendingCount'] === 'number' ? d['pendingCount'] : null,
        registeredAt: prev?.registeredAt ?? at,
        lastSeenAt: at,
      };
      return json(200, { deviceId: id, status: this.state.devices[id]!.status });
    }

    hit = m(/^\/mobile\/briefcase\/cases\/(cps|service)\/([0-9a-f-]{36})$/);
    if (hit && (req.method === 'POST' || req.method === 'DELETE')) {
      const c = findCase(this.state, hit[1] as CaseKind, hit[2]!);
      if (!c || !mayRead(c, user.id)) return errorResponse(404, 'NOT_FOUND', 'Case not found.', correlationId);
      if (req.method === 'POST') {
        if (c.status !== 'open') return errorResponse(422, 'VALIDATION_FAILED', 'Only open cases can be taken offline.', correlationId);
        // MOB-BRF-02: restricted and sealed cases never go offline.
        if ((c.kind === 'cps' && c.restricted) || (c.kind === 'service' && c.sealed))
          return errorResponse(403, 'FORBIDDEN', 'Restricted and sealed cases cannot be taken offline.', correlationId);
        c.removedBy = c.removedBy.filter((u) => u !== user.id);
        if (!c.addedBy.includes(user.id)) c.addedBy.push(user.id);
        return json(200, caseView(this.state, c, user.id, now));
      }
      c.addedBy = c.addedBy.filter((u) => u !== user.id);
      if (!c.removedBy.includes(user.id)) c.removedBy.push(user.id);
      return { status: 204 };
    }

    hit = m(/^\/work\/approvals\/([0-9a-f-]{36})\/decide$/);
    if (req.method === 'POST' && hit) return this.decide(req, hit[1]!, user, body, correlationId, deviceId, now);

    if (req.method === 'GET' && path === '/search') {
      const q = (req.url.searchParams.get('q') ?? '').trim().toLowerCase();
      // CCWIS's search answer (apps/api/src/modules/search/internal/search.controller.ts).
      if (q.length < 2) return json(200, { hits: [], available: true });
      const hits: object[] = [];
      for (const c of this.state.cases) {
        if (!mayRead(c, user.id)) continue;
        if (`${c.caseNumber} ${c.caseLabel}`.toLowerCase().includes(q))
          hits.push({ type: 'case', id: c.id, caseKind: c.kind, title: c.caseLabel, summary: `${c.caseNumber} · ${c.statusLabel}`, onDevice: inBriefcase(c, user.id) });
        for (const p of c.people) {
          const name = `${p.person?.givenName ?? ''} ${p.person?.familyName ?? ''}`.trim();
          if (name.toLowerCase().includes(q) || (p.person?.personNumber ?? '').toLowerCase().includes(q))
            hits.push({ type: 'person', id: p.personId, caseKind: c.kind, title: name, summary: `${c.caseNumber} · ${p.roles.join(', ')}`, onDevice: inBriefcase(c, user.id) });
        }
      }
      return json(200, { hits: hits.slice(0, 50), available: true });
    }

    if (req.method === 'GET' && path === '/mobile/admin/devices') {
      if (!user.roles.includes('supervisor')) return errorResponse(403, 'FORBIDDEN', 'Administrators only.', correlationId);
      return json(200, { devices: Object.values(this.state.devices) });
    }
    hit = m(/^\/mobile\/admin\/devices\/([^/]+)\/(revoke|wipe)$/);
    if (req.method === 'POST' && hit) {
      if (!user.roles.includes('supervisor')) return errorResponse(403, 'FORBIDDEN', 'Administrators only.', correlationId);
      const d = this.state.devices[hit[1]!];
      if (!d) return errorResponse(404, 'NOT_FOUND', 'Device not found.', correlationId);
      d.status = hit[2] === 'wipe' ? 'wipe' : 'revoked';
      return json(200, { deviceId: d.deviceId, status: d.status });
    }

    for (const route of routeHandlers) {
      const out = route(this.state, { method: req.method, path, query: req.url.searchParams, user, origin: this.origin(req), correlationId }, now);
      if (out) return out;
    }

    return errorResponse(404, 'NOT_FOUND', `No route ${req.method} ${API}${path}.`, correlationId);
  }

  /**
   * POST /work/approvals/:id/decide, with CCWIS's checks in its order (approval.service.ts decide,
   * approval-rules.ts assertMayDecide; work.controller.ts DecideBody and parseIfMatch).
   */
  private decide(req: StandInRequest, id: string, user: StandInUser, body: unknown, correlationId: string, deviceId: string | null, now: number): StandInResponse {
    if (user.permissions['workflow.approval.decide'] !== 'use')
      return errorResponse(403, 'FORBIDDEN', 'You do not have permission for this.', correlationId);
    const b = body as { decision?: unknown; note?: unknown } | undefined;
    if (!b || (b.decision !== 'approve' && b.decision !== 'return') || (b.note !== undefined && (typeof b.note !== 'string' || b.note.trim().length > 2000)))
      return errorResponse(422, 'VALIDATION_FAILED', 'The request is not valid.', correlationId, [
        ...(b?.decision !== 'approve' && b?.decision !== 'return' ? [{ field: 'decision', code: 'INVALID', message: 'Choose approve or return.' }] : []),
        ...(b?.note !== undefined && (typeof b?.note !== 'string' || b.note.trim().length > 2000) ? [{ field: 'note', code: 'TOO_LONG', message: 'At most 2,000 characters.' }] : []),
      ]);
    const decision = b.decision as 'approve' | 'return';
    const note = typeof b.note === 'string' ? b.note.trim() : undefined;
    const header = req.headers['if-match'];
    const expected = Number((header ?? '').replace(/^W\//, '').replace(/"/g, ''));
    if (!header || !Number.isInteger(expected) || expected < 0)
      return errorResponse(422, 'VALIDATION_FAILED', 'If-Match with the record version is required for this command.', correlationId, [
        { field: 'If-Match', code: 'REQUIRED', message: 'Send the version you last read' },
      ]);
    const a = this.state.approvals.find((x) => x.id === id);
    if (!a) return errorResponse(404, 'NOT_FOUND', 'Approval not found', correlationId);
    if (a.status !== 'pending') return errorResponse(422, 'INVALID_TRANSITION', 'This item has already been decided', correlationId);
    if (a.version !== expected) return errorResponse(409, 'VERSION_CONFLICT', 'Someone else changed this item. Reload it.', correlationId);
    if (a.assigneeId !== user.id && user.permissions['workflow.approval.reassign'] !== 'use')
      return errorResponse(403, 'FORBIDDEN', 'This was sent to another supervisor. They, or a manager, decide it.', correlationId);
    if (decision === 'return' && !note)
      return errorResponse(422, 'VALIDATION_FAILED', 'Say what needs to change before returning it.', correlationId, [
        { field: 'note', code: 'REQUIRED', message: 'Say what needs to change before returning it.' },
      ]);
    if (decision === 'approve' && a.submittedById === user.id)
      return errorResponse(403, 'FORBIDDEN', 'You cannot approve something you submitted.', correlationId);
    const at = new Date(now).toISOString();
    const outcome = approvalKinds.get(a.kind)?.(this.state, a, decision, note ?? null, user, now);
    a.status = decision === 'approve' ? 'approved' : 'returned';
    a.version += 1;
    a.decidedAt = at;
    a.decisionNote = note ?? null;
    this.state.audit.push({
      at,
      userId: user.id,
      deviceId,
      correlationId,
      action: `workflow.approval-${decision}`,
      entityType: a.subjectType ?? 'approval',
      entityId: a.subjectId ?? a.id,
      detail: { approvalId: a.id, note: note ?? null },
    });
    return json(200, { id: a.id, decision, version: a.version, ...(outcome && typeof outcome === 'object' ? { outcome } : {}) });
  }

  /** POST /mobile/changes (API contract §7): newer records, removals and changed code tables. */
  changes(user: StandInUser, body: ChangesRequest | undefined, now: number) {
    const held = body?.held ?? { cases: [], contacts: [], referenceData: [] };
    const heldCases = new Map(held.cases.map((c) => [`${c.kind}:${c.id}`, c.version]));
    const heldContacts = new Map(held.contacts.map((c) => [c.id, c.version]));
    const heldRef = new Map(held.referenceData.map((r) => [r.key, r.version]));
    const eligible = this.state.cases.filter((c) => inBriefcase(c, user.id));
    const eligibleKeys = new Set(eligible.map((c) => `${c.kind}:${c.id}`));

    const cases = eligible
      .filter((c) => (heldCases.get(`${c.kind}:${c.id}`) ?? -1) < c.version)
      .map((c) => caseView(this.state, c, user.id, now));
    const removedCases = held.cases
      .filter((c) => !eligibleKeys.has(`${c.kind}:${c.id}`))
      .map((c) => {
        const row = findCase(this.state, c.kind, c.id);
        const reason = !row
          ? 'deleted'
          : row.status !== 'open'
            ? 'closed'
            : row.restricted
              ? 'restricted'
              : row.sealed
                ? 'sealed'
                : row.removedBy.includes(user.id)
                  ? 'removed-by-worker'
                  : 'reassigned';
        return { kind: c.kind, id: c.id, reason };
      });

    const contacts = [];
    const live = new Set<string>();
    for (const c of eligible)
      for (const row of caseContacts(this.state, c, now)) {
        live.add(row.id);
        if ((heldContacts.get(row.id) ?? -1) < row.version)
          contacts.push({ ...contactView(this.state, row, user.id, now), caseKind: c.kind, caseId: c.id });
      }
    const removedContacts = held.contacts.filter((c) => !live.has(c.id)).map((c) => c.id);
    const referenceData: ReferenceTable[] = this.state.referenceData.filter((t) => heldRef.get(t.key) !== t.version);
    const heldForms = new Map((held.forms ?? []).map((f) => [f.key, f.version]));
    const forms = this.state.forms.filter((f) => heldForms.get(f.key) !== f.version);
    return {
      cases,
      removedCases,
      contacts,
      removedContacts,
      referenceData,
      forms,
      approvals: approvalsFor(this.state, user.id),
      notifications: notificationsFor(this.state, user.id),
    };
  }

  // ----- test switches (API contract §12) ---------------------------------------------------------------

  /**
   * GET /__stand-in/devices?user=worker1&status=active&waitMs=8000: the user's devices with that status,
   * answered as soon as there is one or after waitMs (at most 10 s). The app registers the device in
   * the background, so a device test waits here for it instead of failing at once.
   */
  private async waitForDevices(req: StandInRequest): Promise<StandInResponse> {
    const q = req.url.searchParams;
    const until = Date.now() + Math.min(Math.max(Number(q.get('waitMs')) || 0, 0), 10_000);
    const matching = () =>
      Object.values(this.state.devices)
        .map((d) => ({ deviceId: d.deviceId, platform: d.platform, status: d.status, user: this.state.users.find((u) => u.id === d.userId)?.username ?? null }))
        .filter((d) => (!q.get('user') || d.user === q.get('user')) && (!q.get('status') || d.status === q.get('status')));
    for (;;) {
      const found = matching();
      if (found.length || Date.now() >= until) return json(200, { devices: found });
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  /**
   * GET /__stand-in/switches?appearanceApplied=dark&waitMs=8000: the switches, answered as soon as each
   * named switch has the value given, or after waitMs (at most 10 s). The device test scripts change
   * the phone's appearance from outside the app and report it here (maestro/ci/follow-appearance.sh).
   */
  private async waitForSwitches(req: StandInRequest): Promise<StandInResponse> {
    const q = req.url.searchParams;
    const until = Date.now() + Math.min(Math.max(Number(q.get('waitMs')) || 0, 0), 10_000);
    const wanted = [...q.entries()].filter(([k]) => k !== 'waitMs');
    for (;;) {
      const sw = this.state.switches as unknown as Record<string, unknown>;
      if (wanted.every(([k, v]) => String(sw[k]) === v) || Date.now() >= until) return json(200, this.state.switches);
      await new Promise((r) => setTimeout(r, 250));
    }
  }


  /**
   * GET /__stand-in/audit?action=mobile.file.complete&since=<ISO time>&waitMs=8000: the audit, answered
   * as soon as it has that action at or after `since`, or after waitMs (at most 10 s). A device test
   * waits here for what the app sends in the background, so it does not keep reading the phone's
   * screen meanwhile.
   */
  private async waitForAudit(req: StandInRequest): Promise<StandInResponse> {
    const q = req.url.searchParams;
    const until = Date.now() + Math.min(Math.max(Number(q.get('waitMs')) || 0, 0), 10_000);
    const action = q.get('action');
    const since = q.get('since') ?? '';
    for (;;) {
      const audit = this.state.audit.slice(-200);
      if (!action || audit.some((a) => a.action === action && a.at >= since) || Date.now() >= until) return json(200, { audit });
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  private admin(req: StandInRequest, sub: string): StandInResponse {
    const body = req.body.length ? (JSON.parse(text(req.body)) as Record<string, unknown>) : {};
    const s = this.state;
    if (sub === '/switches' && req.method === 'GET') return json(200, s.switches);
    if (sub === '/switches' && req.method === 'POST') {
      s.switches = { ...s.switches, ...(body as object) };
      return json(200, s.switches);
    }
    if (sub === '/summary' && req.method === 'GET')
      return json(200, {
        users: s.users.map((u) => ({ username: u.username, displayName: u.displayName, roles: u.roles })),
        cases: s.cases.map((c) => ({ kind: c.kind, id: c.id, caseNumber: c.caseNumber, label: c.caseLabel, version: c.version, status: c.status, worker: s.users.find((u) => u.id === c.workerId)?.username ?? null })),
        contacts: s.contacts.length,
        devices: Object.values(s.devices).map((d) => ({ deviceId: d.deviceId, platform: d.platform, status: d.status, user: s.users.find((u) => u.id === d.userId)?.username ?? null })),
        documents: Object.values(s.documents).map((d) => ({ id: d.id, fileName: d.fileName, complete: d.complete })),
        switches: s.switches,
        minimumAppVersion: s.minimumAppVersion,
      });
    if (sub === '/audit' && req.method === 'GET') return json(200, { audit: s.audit.slice(-200) });
    let hit = sub.match(/^\/cases\/(cps|service)\/([0-9a-f-]{36})\/(reassign|close|restrict|touch)$/);
    if (hit && req.method === 'POST') {
      const c = findCase(s, hit[1] as CaseKind, hit[2]!);
      if (!c) return json(404, { error: 'no such case' });
      if (hit[3] === 'reassign') c.workerId = s.users.find((u) => u.username === (body['to'] ?? 'worker2'))?.id ?? null;
      if (hit[3] === 'close') c.status = 'closed';
      if (hit[3] === 'restrict') c.restricted = true;
      c.version += 1;
      return json(200, { kind: c.kind, id: c.id, version: c.version, workerId: c.workerId, status: c.status });
    }
    hit = sub.match(/^\/contacts\/([0-9a-f-]{36})\/edit$/);
    if (hit && req.method === 'POST') {
      // Someone else edits the note in CCWIS, so the device's next update meets a version conflict.
      const row = s.contacts.find((x) => x.id === hit![1]);
      if (!row) return json(404, { error: 'no such contact' });
      Object.assign(row, body, { version: row.version + 1, updatedAt: toZonedIso(this.now(), s.timeZone) });
      const c = findCase(s, row.caseKind, row.caseId);
      if (c) c.version += 1;
      return json(200, { id: row.id, version: row.version });
    }
    hit = sub.match(/^\/devices\/([^/]+)\/status$/);
    if (hit && req.method === 'POST') {
      const d = s.devices[hit[1]!];
      if (!d) return json(404, { error: 'no such device' });
      d.status = body['status'] as 'active' | 'revoked' | 'wipe';
      return json(200, d);
    }
    if (sub === '/minimum-version' && req.method === 'POST') {
      s.minimumAppVersion = String(body['version'] ?? '1.0.0');
      return json(200, { minimumAppVersion: s.minimumAppVersion });
    }
    hit = sub.match(/^\/reference\/([a-z-]+)\/retire$/);
    if (hit && req.method === 'POST') {
      const t = s.referenceData.find((x) => x.key === hit![1]);
      if (!t) return json(404, { error: 'no such table' });
      const i = s.referenceData.indexOf(t);
      s.referenceData[i] = { ...t, version: t.version + 1, values: t.values.filter((v) => v.key !== body['code']) };
      return json(200, s.referenceData[i]!);
    }
    if (sub === '/tokens/expire' && req.method === 'POST') {
      for (const k of Object.keys(s.tokens.access)) s.tokens.access[k]!.expiresAt = 0;
      if (body['refresh']) for (const k of Object.keys(s.tokens.refresh)) s.tokens.refresh[k]!.expiresAt = 0;
      return json(200, { ok: true });
    }
    if (sub === '/settings' && req.method === 'POST') {
      s.settings = { ...s.settings, ...(body as object) };
      return json(200, s.settings);
    }
    for (const h of adminHandlers) {
      const out = h(s, { method: req.method, sub, body }, this.now());
      if (out) return out;
    }
    return json(404, { error: 'unknown switch', handlers: [...handlers.keys()] });
  }
}
