import { createHash, randomBytes } from "node:crypto";
import type {
  OidcClient,
  OidcSignInResult,
  OidcTokens,
} from "../../src/runtime/session";

/**
 * The app's sign-in (src/platform/oidc.ts, expo-auth-session) done over real HTTP, step for step as
 * the system browser and expo-auth-session do it (API contract §11): discovery, the provider's sign-in
 * page, the form post, the redirect to the app's scheme with the code and state, and the token
 * exchange with the PKCE verifier. Refresh and revoke go to the discovered endpoints.
 */
export interface Credentials {
  username: string;
  password: string;
  /** The worker closes the browser before signing in. */
  cancel?: boolean;
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  revocation_endpoint: string;
  code_challenge_methods_supported: string[];
}

export const REDIRECT_URI = "ccwisfield://auth/callback";

const b64url = (b: Buffer) => b.toString("base64url");

/** What the browser and provider exchanged, for tests that check the protocol. */
export interface OidcTrace {
  authorizeUrl: string | null;
  loginPageStatus: number | null;
  loginError: string | null;
  redirect: string | null;
  tokenStatus: number | null;
  refreshes: number;
  revoked: string[];
  /** Every access and refresh token the provider issued to this phone. */
  issued: string[];
}

export function httpOidc(
  issuer: string,
  creds: () => Credentials,
): OidcClient & { trace: OidcTrace } {
  let discovery: Discovery | null = null;
  const trace: OidcTrace = {
    authorizeUrl: null,
    loginPageStatus: null,
    loginError: null,
    redirect: null,
    tokenStatus: null,
    refreshes: 0,
    revoked: [],
    issued: [],
  };
  const disc = async (): Promise<Discovery> => {
    if (discovery) return discovery;
    const res = await fetch(`${issuer}/.well-known/openid-configuration`);
    if (!res.ok) throw new Error(`discovery ${res.status}`);
    discovery = (await res.json()) as Discovery;
    return discovery;
  };
  const toTokens = (t: {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  }): OidcTokens => {
    trace.issued.push(
      t.access_token,
      ...(t.refresh_token ? [t.refresh_token] : []),
    );
    return {
      accessToken: t.access_token,
      refreshToken: t.refresh_token ?? null,
      expiresAt: t.expires_in ? Date.now() + t.expires_in * 1000 : null,
    };
  };

  return {
    trace,
    async signIn(): Promise<OidcSignInResult> {
      const d = await disc();
      const c = creds();
      const verifier = b64url(randomBytes(48));
      const challenge = b64url(createHash("sha256").update(verifier).digest());
      const state = b64url(randomBytes(16));
      const url = new URL(d.authorization_endpoint);
      url.search = new URLSearchParams({
        client_id: "ccwis-mobile",
        redirect_uri: REDIRECT_URI,
        response_type: "code",
        scope: "openid profile offline_access",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
        prompt: "login",
      }).toString();
      trace.authorizeUrl = url.toString();

      // The system browser opens the provider's page.
      const page = await fetch(url);
      trace.loginPageStatus = page.status;
      const html = await page.text();
      if (c.cancel) return { ok: false, cancelled: true, message: "cancel" };

      // The worker fills in the form; the browser posts every field of it to the page's own URL.
      const form = new URLSearchParams();
      for (const m of html.matchAll(
        /<input type="hidden" name="([^"]+)" value="([^"]*)">/g,
      ))
        form.set(m[1]!, decodeEntities(m[2]!));
      form.set("username", c.username);
      form.set("password", c.password);
      const post = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        redirect: "manual",
      });
      if (post.status !== 302) {
        const body = await post.text();
        trace.loginError =
          /<p class="err" role="alert">([^<]+)<\/p>/.exec(body)?.[1] ??
          `HTTP ${post.status}`;
        // The worker gives up and closes the browser.
        return { ok: false, cancelled: true, message: trace.loginError };
      }
      const location = post.headers.get("location") ?? "";
      trace.redirect = location;
      const back = new URL(location);
      if (`${back.protocol}//${back.host}${back.pathname}` !== REDIRECT_URI)
        return { ok: false, cancelled: false, message: "wrong redirect" };
      if (back.searchParams.get("state") !== state)
        return { ok: false, cancelled: false, message: "state mismatch" };
      const code = back.searchParams.get("code");
      if (!code)
        return {
          ok: false,
          cancelled: false,
          message: "No authorization code.",
        };

      const res = await fetch(d.token_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: "ccwis-mobile",
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
        }).toString(),
      });
      trace.tokenStatus = res.status;
      if (!res.ok)
        return {
          ok: false,
          cancelled: false,
          message:
            ((await res.json()) as { error_description?: string })
              .error_description ?? "Sign-in failed.",
        };
      return {
        ok: true,
        tokens: toTokens(
          (await res.json()) as {
            access_token: string;
            refresh_token?: string;
            expires_in?: number;
          },
        ),
      };
    },
    async refresh(refreshToken) {
      const d = await disc();
      trace.refreshes += 1;
      // A network failure throws (the session keeps the token); a refusal returns null, like TokenError.
      const res = await fetch(d.token_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: "ccwis-mobile",
          refresh_token: refreshToken,
        }).toString(),
      });
      if (res.status === 400 || res.status === 401) return null;
      if (!res.ok) throw new Error(`token ${res.status}`);
      return toTokens(
        (await res.json()) as {
          access_token: string;
          refresh_token?: string;
          expires_in?: number;
        },
      );
    },
    async revoke(token) {
      const d = await disc();
      trace.revoked.push(token);
      await fetch(d.revocation_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: "ccwis-mobile",
          token,
          token_type_hint: "refresh_token",
        }).toString(),
      });
    },
  };
}

function decodeEntities(v: string): string {
  return v.replace(/&#(\d+);/g, (_, n: string) =>
    String.fromCharCode(Number(n)),
  );
}
