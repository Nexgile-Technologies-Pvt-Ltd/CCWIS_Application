#!/usr/bin/env node
// Generates the development Keycloak realm with the prototype's 21 roles (engineering-standard §11)
// and one development-only role (dev-expunged-reader, never a product default).
// Input:  docs/inputs/phase4/src/data/model2.json (roles)
// Output: infra/docker/keycloak/realm-ccwis.json — do not edit by hand; run `pnpm generate`.
// No users and no secrets are generated: create synthetic users in the admin console or with a
// local script that reads passwords from your environment.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const model = JSON.parse(readFileSync(join(root, 'docs/inputs/phase4/src/data/model2.json'), 'utf8'));

const publicClient = (clientId, name, port) => ({
  clientId,
  name,
  enabled: true,
  publicClient: true,
  standardFlowEnabled: true,
  directAccessGrantsEnabled: false,
  implicitFlowEnabled: false,
  redirectUris: [`http://localhost:${port}/*`],
  webOrigins: [`http://localhost:${port}`],
  attributes: {
    'pkce.code.challenge.method': 'S256',
    'post.logout.redirect.uris': `http://localhost:${port}/*`,
  },
  protocol: 'openid-connect',
  // The API only accepts tokens issued for it (OIDC_AUDIENCE, apps/api).
  protocolMappers: [
    {
      name: 'ccwis-api-audience',
      protocol: 'openid-connect',
      protocolMapper: 'oidc-audience-mapper',
      config: {
        'included.custom.audience': 'ccwis-api',
        'access.token.claim': 'true',
        'id.token.claim': 'false',
      },
    },
  ],
});

const audienceMapper = {
  name: 'ccwis-api-audience',
  protocol: 'openid-connect',
  protocolMapper: 'oidc-audience-mapper',
  config: {
    'included.custom.audience': 'ccwis-api',
    'access.token.claim': 'true',
    'id.token.claim': 'false',
  },
};

/**
 * A system client for an interface (increment 67, Q56-2): client-credentials only, no browser
 * sign-in. Keycloak generates its secret on import; it is read from the admin console (locally) or
 * set from Secrets Manager (deployed), never written here. Its service account maps to an app user
 * whose role holds only the interface's permissions.
 */
const systemClient = (clientId, name) => ({
  clientId,
  name,
  enabled: true,
  publicClient: false,
  clientAuthenticatorType: 'client-secret',
  serviceAccountsEnabled: true,
  standardFlowEnabled: false,
  directAccessGrantsEnabled: false,
  implicitFlowEnabled: false,
  protocol: 'openid-connect',
  protocolMappers: [audienceMapper],
});

/**
 * The CCWIS Field mobile app (technical documentation §8.1, C9): a native public client, Authorization
 * Code with PKCE (S256), no secret, redirecting to the app's own URL scheme (`ccwisfield`, app.json).
 * Its tokens carry the ccwis-api audience like the web's. The app asks for offline_access so queued
 * work syncs after an offline period (the realm's offline session limits are decision D3).
 */
const nativeClient = (clientId, name, redirectUri) => ({
  clientId,
  name,
  enabled: true,
  publicClient: true,
  standardFlowEnabled: true,
  directAccessGrantsEnabled: false,
  implicitFlowEnabled: false,
  redirectUris: [redirectUri],
  attributes: {
    'pkce.code.challenge.method': 'S256',
    'post.logout.redirect.uris': redirectUri,
  },
  protocol: 'openid-connect',
  protocolMappers: [audienceMapper],
});

const realm = {
  realm: 'ccwis',
  displayName: 'CCWIS (development, synthetic data only)',
  // Increment 81: the CCWIS sign-in theme (infra/docker/keycloak/themes/ccwis).
  loginTheme: 'ccwis',
  enabled: true,
  sslRequired: 'external',
  registrationAllowed: false,
  loginWithEmailAllowed: true,
  bruteForceProtected: true,
  failureFactor: 5,
  passwordPolicy: 'length(12) and notUsername and passwordHistory(5)',
  accessTokenLifespan: 300,
  ssoSessionIdleTimeout: 1800,
  roles: {
    realm: [
      ...model.roles.map((r) => ({
        name: r.id,
        description: r.name,
        attributes: { portal: [String(r.id.startsWith('portal-'))] },
      })),
      // Development only, never a product default: the special user of CJAMS SuperUserExpungement
      // (APX-23). tools/seed-dev.mjs gives its database role `investigation.expunged.read`.
      {
        name: 'dev-expunged-reader',
        description: 'SYN Expunged records reader (development only)',
        attributes: { portal: ['false'], devOnly: ['true'] },
      },
    ],
  },
  clients: [
    publicClient('ccwis-web', 'CCWIS staff application', 4200),
    publicClient('ccwis-portal', 'CCWIS public portal', 4300),
    systemClient('ccwis-provider-interface', 'Provider interface (provider product and licensing)'),
    nativeClient('ccwis-mobile', 'CCWIS Field mobile app', 'ccwisfield://auth/callback'),
  ],
};

const out = join(root, 'infra/docker/keycloak/realm-ccwis.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(realm, null, 2)}\n`);
console.log(`gen-keycloak-realm: ${realm.roles.realm.length} roles`);
