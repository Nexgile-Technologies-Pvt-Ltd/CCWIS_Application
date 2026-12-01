import { UnauthenticatedError } from '@ccwis/contracts';
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from 'jose';
import type { TokenVerifier } from '../platform.api.js';

/**
 * Verifies Keycloak access tokens: signature from the realm JWKS, issuer, audience and expiry.
 * The product stores no passwords (BR-SEC-001); identity comes only from a verified token.
 */
export class OidcTokenVerifier implements TokenVerifier {
  private readonly keys: JWTVerifyGetKey;

  constructor(
    private readonly issuer: string,
    private readonly audience: string,
    keys?: JWTVerifyGetKey,
    jwksUrl?: string,
  ) {
    this.keys = keys ?? createRemoteJWKSet(new URL(jwksUrl ?? `${issuer}/protocol/openid-connect/certs`));
  }

  async verify(token: string): Promise<{ subject: string }> {
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['RS256'],
      });
      if (!payload.sub) throw new UnauthenticatedError('Token has no subject');
      return { subject: payload.sub };
    } catch (err) {
      if (err instanceof UnauthenticatedError) throw err;
      throw new UnauthenticatedError('Session is not valid. Sign in again.');
    }
  }
}
