import * as AuthSession from 'expo-auth-session';
import type { OidcClient, OidcTokens } from '@/runtime/session';
import type { AppConfig } from '@/runtime/config';

/**
 * OIDC Authorization Code with PKCE (S256) in the system browser (MOB-AUTH-01; API contract §11),
 * through expo-auth-session. The identity provider's own page does MFA. Tokens never go in URLs or
 * logs; the session keeps the access token in memory and seals the refresh token.
 */
export function createOidcClient(cfg: AppConfig): OidcClient {
  let discovery: AuthSession.DiscoveryDocument | null = null;
  const disc = async () => (discovery ??= await AuthSession.fetchDiscoveryAsync(cfg.issuer));
  const redirectUri = AuthSession.makeRedirectUri({ scheme: cfg.scheme, path: cfg.redirectPath });
  const toTokens = (t: AuthSession.TokenResponse): OidcTokens => ({
    accessToken: t.accessToken,
    refreshToken: t.refreshToken ?? null,
    expiresAt: t.expiresIn ? (t.issuedAt + t.expiresIn) * 1000 : null,
  });

  return {
    async signIn() {
      const d = await disc();
      const request = new AuthSession.AuthRequest({
        clientId: cfg.clientId,
        redirectUri,
        scopes: ['openid', 'profile', 'offline_access'],
        responseType: AuthSession.ResponseType.Code,
        usePKCE: true,
        codeChallengeMethod: AuthSession.CodeChallengeMethod.S256,
        // A fresh sign-in every time, so a shared device never reuses someone else's browser session.
        prompt: AuthSession.Prompt.Login,
      });
      const result = await request.promptAsync(d);
      if (result.type !== 'success') {
        return {
          ok: false,
          cancelled: result.type === 'cancel' || result.type === 'dismiss',
          message: result.type === 'error' ? (result.error?.description ?? result.error?.message ?? 'Sign-in failed.') : result.type,
        };
      }
      const code = result.params['code'];
      if (!code || !request.codeVerifier) return { ok: false, cancelled: false, message: 'No authorization code.' };
      const tokens = await AuthSession.exchangeCodeAsync(
        { clientId: cfg.clientId, code, redirectUri, extraParams: { code_verifier: request.codeVerifier } },
        d,
      );
      return { ok: true, tokens: toTokens(tokens) };
    },
    async refresh(refreshToken) {
      const d = await disc();
      try {
        return toTokens(await AuthSession.refreshAsync({ clientId: cfg.clientId, refreshToken }, d));
      } catch (e) {
        // The provider refused the token: the worker must sign in again. Anything else (no network)
        // is thrown, so the session keeps the refresh token and tries later.
        if (e instanceof AuthSession.TokenError) return null;
        throw e;
      }
    },
    async revoke(token) {
      const d = await disc();
      await AuthSession.revokeAsync({ clientId: cfg.clientId, token, tokenTypeHint: 'refresh_token' as AuthSession.TokenTypeHint }, d);
    },
  };
}
