import { type EnvironmentProviders, inject, Injectable, makeEnvironmentProviders } from '@angular/core';
import { type CanActivateFn } from '@angular/router';
import {
  autoLoginPartialRoutesGuard,
  OidcSecurityService,
  provideAuth,
  withAppInitializerAuthCheck,
} from 'angular-auth-oidc-client';
import { map, type Observable, of } from 'rxjs';
import { environment } from '../../../environments/environment';

/** What the rest of the app needs from authentication; nothing else touches the OIDC library. */
export abstract class AuthSession {
  abstract accessToken(): Observable<string>;
  abstract signOut(): void;
  /** Starts a fresh sign-in (after a sign-in that did not complete). */
  abstract signIn(): void;
}

@Injectable()
class OidcAuthSession extends AuthSession {
  private readonly oidc = inject(OidcSecurityService);

  accessToken(): Observable<string> {
    return this.oidc.getAccessToken();
  }

  signOut(): void {
    this.oidc.logoff().subscribe();
  }

  signIn(): void {
    // Drop whatever the failed attempt left in this tab, then go to Keycloak again.
    this.oidc.logoffLocal();
    this.oidc.authorize();
  }
}

/** e2e builds only: a fixed token for a Playwright-mocked API. */
@Injectable()
class StubAuthSession extends AuthSession {
  accessToken(): Observable<string> {
    return of('e2e-synthetic-token');
  }

  signOut(): void {
    // Nothing to sign out of in e2e builds.
  }

  signIn(): void {
    // Nothing to sign in to in e2e builds.
  }
}

/**
 * Keycloak sign-in with authorization code + PKCE (BR-SEC-001: the product stores no passwords).
 * Tokens are kept in this tab's session storage (cleared when it closes); refresh tokens renew the session.
 */
export function provideAuthentication(): EnvironmentProviders {
  if (environment.auth === 'stub') {
    return makeEnvironmentProviders([{ provide: AuthSession, useClass: StubAuthSession }]);
  }
  return makeEnvironmentProviders([
    provideAuth(
      {
        config: {
          authority: environment.authority,
          clientId: environment.clientId,
          redirectUrl: window.location.origin,
          postLogoutRedirectUri: window.location.origin,
          scope: 'openid profile email offline_access',
          responseType: 'code',
          silentRenew: true,
          useRefreshToken: true,
          secureRoutes: [environment.apiBase],
          // A sign-in that does not complete (e.g. the computer's clock is wrong, so the token
          // looks expired) lands on a page that says so, instead of "Page not found".
          unauthorizedRoute: '/unauthorized',
          forbiddenRoute: '/unauthorized',
        },
      },
      // Processes the authorization code on return from Keycloak before routing starts.
      withAppInitializerAuthCheck(),
    ),
    { provide: AuthSession, useClass: OidcAuthSession },
  ]);
}

/** Route guard: sign in first (OIDC), or pass straight through in e2e builds. */
export const signedIn: CanActivateFn = (route, state) => {
  if (environment.auth === 'stub') return true;
  return autoLoginPartialRoutesGuard(route, state);
};

export const tokenOrEmpty = (session: AuthSession): Observable<string> =>
  session.accessToken().pipe(map((t) => t ?? ''));
