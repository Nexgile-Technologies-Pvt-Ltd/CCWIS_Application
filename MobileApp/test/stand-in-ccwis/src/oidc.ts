import { createHash, randomBytes } from 'node:crypto';
import type { StandInState, StandInUser } from './state';

/**
 * A small OIDC provider (API contract §11–§12): discovery, authorize, token (authorization code
 * with PKCE S256, refresh token rotation), revocation and logout, at Keycloak's paths, so the app's
 * sign-in code is the same as against the CCWIS realm.
 */
export const REALM_PATH = '/realms/ccwis';
export const CLIENT_ID = 'ccwis-mobile';
export const ACCESS_TTL_SECONDS = 300;
export const REFRESH_TTL_SECONDS = 72 * 3600;
/** Synthetic sign-in for development only. Every seeded user signs in with this password. */
export const DEV_PASSWORD = 'field-demo';

export function discovery(origin: string) {
  const issuer = `${origin}${REALM_PATH}`;
  const base = `${issuer}/protocol/openid-connect`;
  return {
    issuer,
    authorization_endpoint: `${base}/auth`,
    token_endpoint: `${base}/token`,
    revocation_endpoint: `${base}/revoke`,
    end_session_endpoint: `${base}/logout`,
    userinfo_endpoint: `${base}/userinfo`,
    jwks_uri: `${base}/certs`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['none'],
    scopes_supported: ['openid', 'profile', 'offline_access'],
    token_endpoint_auth_methods_supported: ['none'],
  };
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function loginPage(params: URLSearchParams, users: readonly StandInUser[], error?: string): string {
  const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'nonce', 'scope', 'response_type']
    .map((k) => `<input type="hidden" name="${k}" value="${esc(params.get(k) ?? '')}">`)
    .join('');
  const options = users.map((u) => `<option value="${esc(u.username)}">${esc(u.displayName)} (${esc(u.username)})</option>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in: stand-in CCWIS</title>
<style>body{font-family:system-ui,sans-serif;margin:0;background:#f0f0f0;color:#1b1b1b}main{max-width:420px;margin:0 auto;padding:24px}
h1{font-size:22px}label{display:block;margin:16px 0 6px;font-weight:600}select,input[type=password]{width:100%;font-size:18px;padding:12px;box-sizing:border-box;border:1px solid #565c65;border-radius:4px}
button{margin-top:24px;width:100%;font-size:18px;padding:14px;background:#1a4480;color:#fff;border:0;border-radius:4px}.err{color:#b50909;margin-top:12px}.note{font-size:14px;color:#565c65}</style></head>
<body><main><h1>Stand-in CCWIS sign-in</h1><p class="note">Development server with synthetic data only.</p>
<form method="post">${hidden}<label for="u">User</label><select id="u" name="username">${options}</select>
<label for="p">Password</label><input id="p" type="password" name="password" autocomplete="current-password" autofocus>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<button type="submit">Sign in</button></form></main></body></html>`;
}

export interface AuthorizeOutcome {
  status: number;
  location?: string;
  html?: string;
}

export function authorize(state: StandInState, params: URLSearchParams, now: number): AuthorizeOutcome {
  const redirectUri = params.get('redirect_uri') ?? '';
  const clientId = params.get('client_id') ?? '';
  const challenge = params.get('code_challenge') ?? '';
  const method = params.get('code_challenge_method') ?? '';
  if (clientId !== CLIENT_ID || !redirectUri) return { status: 400, html: 'Unknown client or redirect.' };
  if (!challenge || method !== 'S256') return { status: 400, html: 'PKCE with S256 is required.' };
  const user = state.users.find((u) => u.username === params.get('username'));
  if (!user || params.get('password') !== DEV_PASSWORD)
    return { status: 200, html: loginPage(params, state.users, 'The user name or password is not correct.') };
  const code = randomBytes(24).toString('base64url');
  state.tokens.codes[code] = {
    userId: user.id,
    clientId,
    redirectUri,
    challenge,
    method,
    nonce: params.get('nonce'),
    expiresAt: now + 60_000,
  };
  const url = new URL(redirectUri);
  url.searchParams.set('code', code);
  if (params.get('state')) url.searchParams.set('state', params.get('state')!);
  return { status: 302, location: url.toString() };
}

function b64url(v: object): string {
  return Buffer.from(JSON.stringify(v)).toString('base64url');
}

function issue(state: StandInState, user: StandInUser, origin: string, now: number, nonce: string | null) {
  const access = randomBytes(24).toString('base64url');
  const refresh = randomBytes(32).toString('base64url');
  state.tokens.access[access] = { userId: user.id, expiresAt: now + ACCESS_TTL_SECONDS * 1000 };
  state.tokens.refresh[refresh] = { userId: user.id, expiresAt: now + REFRESH_TTL_SECONDS * 1000 };
  const idToken = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({
    iss: `${origin}${REALM_PATH}`,
    aud: CLIENT_ID,
    sub: user.id,
    name: user.displayName,
    preferred_username: user.username,
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + ACCESS_TTL_SECONDS,
    ...(nonce ? { nonce } : {}),
  })}.`;
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_SECONDS,
    refresh_token: refresh,
    refresh_expires_in: REFRESH_TTL_SECONDS,
    id_token: idToken,
    scope: 'openid profile offline_access',
  };
}

export function token(state: StandInState, form: URLSearchParams, origin: string, now: number): { status: number; body: object } {
  const grant = form.get('grant_type');
  const bad = (error: string, description: string) => ({ status: 400, body: { error, error_description: description } });
  if (form.get('client_id') !== CLIENT_ID) return bad('invalid_client', 'Unknown client.');
  if (grant === 'authorization_code') {
    const code = form.get('code') ?? '';
    const entry = state.tokens.codes[code];
    delete state.tokens.codes[code];
    if (!entry || entry.expiresAt < now) return bad('invalid_grant', 'The code is not valid.');
    if (entry.redirectUri !== form.get('redirect_uri')) return bad('invalid_grant', 'The redirect does not match.');
    const verifier = form.get('code_verifier') ?? '';
    const computed = createHash('sha256').update(verifier).digest('base64url');
    if (computed !== entry.challenge) return bad('invalid_grant', 'PKCE verification failed.');
    const user = state.users.find((u) => u.id === entry.userId);
    if (!user) return bad('invalid_grant', 'Unknown user.');
    return { status: 200, body: issue(state, user, origin, now, entry.nonce) };
  }
  if (grant === 'refresh_token') {
    const rt = form.get('refresh_token') ?? '';
    const entry = state.tokens.refresh[rt];
    delete state.tokens.refresh[rt]; // rotation: a refresh token works once
    if (!entry || entry.expiresAt < now) return bad('invalid_grant', 'The session has ended. Sign in again.');
    const user = state.users.find((u) => u.id === entry.userId);
    if (!user) return bad('invalid_grant', 'Unknown user.');
    return { status: 200, body: issue(state, user, origin, now, null) };
  }
  return bad('unsupported_grant_type', 'Only authorization_code and refresh_token are supported.');
}

export function revoke(state: StandInState, form: URLSearchParams): void {
  const t = form.get('token') ?? '';
  delete state.tokens.refresh[t];
  delete state.tokens.access[t];
}

export function userForAccessToken(state: StandInState, token: string | null, now: number): StandInUser | null {
  if (!token) return null;
  const entry = state.tokens.access[token];
  if (!entry || entry.expiresAt < now) return null;
  return state.users.find((u) => u.id === entry.userId) ?? null;
}

export function pruneTokens(state: StandInState, now: number): void {
  for (const bag of [state.tokens.access, state.tokens.refresh, state.tokens.codes] as Record<string, { expiresAt: number }>[])
    for (const [k, v] of Object.entries(bag)) if (v.expiresAt < now) delete bag[k];
}
