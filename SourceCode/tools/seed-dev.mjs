#!/usr/bin/env node
// Seeds the LOCAL dev stack with a synthetic tenant so the team can sign in and walk CPS-IR and the
// configuration-change flow: agency, the 21 prototype roles with the product role grants, one
// synthetic user per CPS-IR role in both the database and Keycloak, and the product-default
// configuration (via apps/api/dist/cli/provision.js; run `pnpm build` first). Idempotent. Local only: refuses non-localhost targets.
// Reads everything from .env (git-ignored): DATABASE_URL, TENANT_AGENCY_ID, KEYCLOAK_ADMIN,
// KEYCLOAK_ADMIN_PASSWORD, DEV_USER_PASSWORD. Never prints secrets.
// The AWS dev environment (docs/plans/aws-deployment-plan.md) is seeded the same way through an AWS
// Session Manager tunnel, so its database and Keycloak are still on localhost: SEED_ENV_FILE picks
// the env file (default .env), SEED_KEYCLOAK_URL the tunnelled Keycloak (default
// http://localhost:8080) and SEED_WEB_URL adds the environment's web address to the sign-in client.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'db/package.json'));
const pg = require('pg');

const ENV_FILE = process.env.SEED_ENV_FILE || '.env';
const env = Object.fromEntries(
  readFileSync(join(root, ENV_FILE), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
for (const k of [
  'DATABASE_URL',
  'TENANT_AGENCY_ID',
  'KEYCLOAK_ADMIN',
  'KEYCLOAK_ADMIN_PASSWORD',
  'DEV_USER_PASSWORD',
]) {
  if (!env[k]) throw new Error(`${k} is missing in .env`);
}
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(env.DATABASE_URL))
  throw new Error('seed-dev only targets a local database');
const KC = process.env.SEED_KEYCLOAK_URL || 'http://localhost:8080';
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(KC))
  throw new Error('seed-dev only targets a local Keycloak');
const WEB_URL = process.env.SEED_WEB_URL || '';
if (WEB_URL && !/^https:\/\/[a-z0-9.-]+$/.test(WEB_URL))
  throw new Error('SEED_WEB_URL must be an https origin');
const SYSTEM = '00000000-0000-7000-8000-000000000000';
const model = JSON.parse(readFileSync(join(root, 'docs/inputs/phase4/src/data/model2.json'), 'utf8'));
const { ROLE_GRANTS, PROVIDER_INTERFACE_ROLE } = await import(
  pathToFileURL(join(root, 'packages/model/dist/index.js')).href
);
// Product roles beyond the prototype's 21 (increment 67: the provider interface's system role).
const SYSTEM_ROLES = [{ id: PROVIDER_INTERFACE_ROLE, name: 'Provider interface (system)' }];
/**
 * Development-only roles, never product defaults (no product role holds `investigation.expunged.read`,
 * increment 172). `dev-expunged-reader` is the special user of CJAMS SuperUserExpungement (APX-23):
 * the appeal worker's grants plus the expunged-records read and global search. The Keycloak realm
 * role of the same name comes from tools/gen-keycloak-realm.mjs.
 */
const DEV_ROLES = [
  {
    id: 'dev-expunged-reader',
    name: 'SYN Expunged records reader (development only)',
    grants: [
      ...ROLE_GRANTS['appeal'],
      ['investigation.expunged.read', 'use'],
      ['search.global.read', 'read'],
    ],
  },
];
const INTERFACE_CLIENT = 'ccwis-provider-interface';
// The CCWIS Field mobile app's sign-in client (technical documentation C9), as gen-keycloak-realm.mjs
// generates it; created here for a realm imported before it existed.
const MOBILE_CLIENT = 'ccwis-mobile';
const MOBILE_REDIRECT = 'ccwisfield://auth/callback';
/**
 * Development only, never a product default: the CCWIS Field mobile app needs `mobile.app.use`
 * (technical documentation §12.4: rollout grants it to a pilot role), so the synthetic caseworkers
 * and supervisors can use it here, and the administrator manages devices.
 */
const DEV_MOBILE_GRANTS = {
  caseworker: [['mobile.app.use', 'use']],
  casesup: [['mobile.app.use', 'use']],
  admin: [['mobile.device.manage', 'use']],
};

const ADMIN_GRANTS = [
  ['platform.session.read', 'read'],
  ['config.change-package.read', 'use'],
  ['config.change-package.author', 'use'],
  ['config.change-package.approve', 'use'],
  ['config.change-package.promote', 'use'],
  ['config.code-table.read', 'read'],
  // Q38-1 (increment 56): provider households, until the provider interface sends them.
  ['provider.household.use', 'use'],
  ['documents.document.read', 'read'],
  ['documents.document.upload', 'use'],
  ['search.global.read', 'read'],
  // Increment 111: organisation units and users' home teams.
  ['platform.org-unit.manage', 'use'],
  // Increment 158 (F5, PO 2026-11-01): administrators merge and unmerge duplicate person records.
  ['person.person.read', 'read'],
  ['person.person.merge', 'use'],
  // Increment 166: the interface monitor (configure adapters, replay dead letters).
  ['interfaces.adapter.read', 'read'],
  ['interfaces.adapter.manage', 'use'],
  ['interfaces.exchange.replay', 'use'],
];
const USERS = [
  { username: 'syn.admin1', name: 'SYN Admin One', roles: ['admin'], unit: 'county' },
  { username: 'syn.admin2', name: 'SYN Admin Two', roles: ['admin'], unit: 'county' },
  { username: 'syn.intake', name: 'SYN Intake Worker', roles: ['intake'], unit: 'intake' },
  { username: 'syn.supervisor', name: 'SYN Case Supervisor', roles: ['casesup'], unit: 'cps' },
  { username: 'syn.caseworker', name: 'SYN Case Worker', roles: ['caseworker'], unit: 'cps' },
  { username: 'syn.caseworker2', name: 'SYN Second Case Worker', roles: ['caseworker'], unit: 'inhome' },
  { username: 'syn.appeal', name: 'SYN Appeal Worker', roles: ['appeal'], unit: 'county' },
  { username: 'syn.director', name: 'SYN Director', roles: ['director'], unit: 'county' },
  // Increment 168: purchases above $5,000 have a program manager and a director level (two people).
  { username: 'syn.director2', name: 'SYN Second Director', roles: ['director'], unit: 'county' },
  { username: 'syn.ivespec', name: 'SYN IV-E Specialist', roles: ['ivespec'], unit: 'fiscal' },
  { username: 'syn.ivesup', name: 'SYN IV-E Supervisor', roles: ['ivesup'], unit: 'fiscal' },
  { username: 'syn.finworker', name: 'SYN Fiscal Worker', roles: ['finworker'], unit: 'fiscal' },
  { username: 'syn.fiscalsup', name: 'SYN Fiscal Supervisor', roles: ['fiscalsup'], unit: 'fiscal' },
  // Increment 232 (OOH-44): a purchase's payment approval is never decided by whoever approved its
  // funding, so the live walks need a second fiscal supervisor.
  { username: 'syn.fiscalsup2', name: 'SYN Second Fiscal Supervisor', roles: ['fiscalsup'], unit: 'fiscal' },
  { username: 'syn.qa', name: 'SYN AFCARS Data Lead', roles: ['qa'], unit: 'state' },
  { username: 'syn.state', name: 'SYN Compact Administrator', roles: ['state'], unit: 'state' },
  // Development only (APX-23): the special user who may read expunged records.
  {
    username: 'syn.expunge',
    name: 'SYN Expunged Records Reader',
    roles: ['dev-expunged-reader'],
    unit: 'county',
  },
];

/** Increment 111: the synthetic hierarchy (state, region, county, teams); key → [parent key, level, name]. */
const ORG_UNITS = [
  ['state', null, 'state', 'SYN State'],
  ['region', 'state', 'region', 'SYN Central Region'],
  ['county', 'region', 'county', 'Demo County'],
  ['intake', 'county', 'unit', 'SYN Intake Team'],
  ['cps', 'county', 'unit', 'SYN CPS Team 1'],
  ['inhome', 'county', 'unit', 'SYN In-Home Services Team'],
  ['fiscal', 'county', 'unit', 'SYN Fiscal and Eligibility Team'],
  // Product owner 2026-11-04 (Q2): more demo counties, each with its own teams.
  ['county1', 'region', 'county', 'Demo County 1'],
  ['county1-intake', 'county1', 'unit', 'SYN Demo 1 Intake Team'],
  ['county1-cps', 'county1', 'unit', 'SYN Demo 1 CPS Team'],
  ['county1-inhome', 'county1', 'unit', 'SYN Demo 1 In-Home Services Team'],
  ['county2', 'region', 'county', 'Demo County 2'],
  ['county2-intake', 'county2', 'unit', 'SYN Demo 2 Intake Team'],
  ['county2-cps', 'county2', 'unit', 'SYN Demo 2 CPS Team'],
  ['county2-inhome', 'county2', 'unit', 'SYN Demo 2 In-Home Services Team'],
];

async function kc(path, init = {}, token) {
  const res = await fetch(`${KC}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (!res.ok && res.status !== 409)
    throw new Error(`Keycloak ${init.method ?? 'GET'} ${path}: ${res.status}`);
  if (res.status === 201) return { created: true };
  return res.status === 204 || res.status === 409 ? null : res.json();
}

async function keycloakUsers() {
  const form = new URLSearchParams({
    grant_type: 'password',
    client_id: 'admin-cli',
    username: env.KEYCLOAK_ADMIN,
    password: env.KEYCLOAK_ADMIN_PASSWORD,
  });
  const tokenRes = await fetch(`${KC}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: form,
  });
  if (!tokenRes.ok) throw new Error(`Keycloak admin sign-in failed: ${tokenRes.status}`);
  const { access_token: token } = await tokenRes.json();
  // The AWS dev environment: its web address may sign in with the web client.
  if (WEB_URL) {
    const [web] = await kc('/admin/realms/ccwis/clients?clientId=ccwis-web', {}, token);
    if (web) {
      const add = (list, v) => ((list ?? []).includes(v) ? list : [...(list ?? []), v]);
      await kc(
        `/admin/realms/ccwis/clients/${web.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...web,
            redirectUris: add(web.redirectUris, `${WEB_URL}/*`),
            webOrigins: add(web.webOrigins, WEB_URL),
            attributes: {
              ...web.attributes,
              'post.logout.redirect.uris': `${WEB_URL}/*##http://localhost:4200/*`,
            },
          }),
        },
        token,
      );
    }
  }
  // Increment 81: the CCWIS sign-in theme, also for a realm imported before it existed.
  await kc('/admin/realms/ccwis', { method: 'PUT', body: JSON.stringify({ loginTheme: 'ccwis' }) }, token);
  const ids = {};
  // Increment 67 (Q56-2): the provider interface's service account, created by the realm import
  // (or here for a realm imported earlier). Its secret stays in Keycloak.
  let [client] = await kc(`/admin/realms/ccwis/clients?clientId=${INTERFACE_CLIENT}`, {}, token);
  if (!client) {
    await kc(
      '/admin/realms/ccwis/clients',
      {
        method: 'POST',
        body: JSON.stringify({
          clientId: INTERFACE_CLIENT,
          name: 'Provider interface (provider product and licensing)',
          enabled: true,
          publicClient: false,
          clientAuthenticatorType: 'client-secret',
          serviceAccountsEnabled: true,
          standardFlowEnabled: false,
          directAccessGrantsEnabled: false,
          protocol: 'openid-connect',
        }),
      },
      token,
    );
    [client] = await kc(`/admin/realms/ccwis/clients?clientId=${INTERFACE_CLIENT}`, {}, token);
  }
  const account = await kc(`/admin/realms/ccwis/clients/${client.id}/service-account-user`, {}, token);
  ids[INTERFACE_CLIENT] = account.id;
  const [mobile] = await kc(`/admin/realms/ccwis/clients?clientId=${MOBILE_CLIENT}`, {}, token);
  if (!mobile)
    await kc(
      '/admin/realms/ccwis/clients',
      {
        method: 'POST',
        body: JSON.stringify({
          clientId: MOBILE_CLIENT,
          name: 'CCWIS Field mobile app',
          enabled: true,
          publicClient: true,
          standardFlowEnabled: true,
          directAccessGrantsEnabled: false,
          implicitFlowEnabled: false,
          redirectUris: [MOBILE_REDIRECT],
          attributes: { 'pkce.code.challenge.method': 'S256', 'post.logout.redirect.uris': MOBILE_REDIRECT },
          protocol: 'openid-connect',
        }),
      },
      token,
    );
  await ensureAudienceMapper(token);
  for (const u of USERS) {
    const [first, ...rest] = u.name.split(' ');
    const createdUser = await kc(
      '/admin/realms/ccwis/users',
      {
        method: 'POST',
        body: JSON.stringify({
          username: u.username,
          enabled: true,
          firstName: first,
          lastName: rest.join(' '),
          email: `${u.username}@example.test`,
          emailVerified: true,
        }),
      },
      token,
    );
    const [found] = await kc(
      `/admin/realms/ccwis/users?exact=true&username=${encodeURIComponent(u.username)}`,
      {},
      token,
    );
    // Existing users keep their password (the realm refuses reusing one of the last five).
    if (createdUser?.created)
      await kc(
        `/admin/realms/ccwis/users/${found.id}/reset-password`,
        {
          method: 'PUT',
          body: JSON.stringify({ type: 'password', value: env.DEV_USER_PASSWORD, temporary: false }),
        },
        token,
      );
    ids[u.username] = found.id;
    // Development-only realm roles (a realm imported before they existed gets them here).
    for (const role of DEV_ROLES.filter((r) => u.roles.includes(r.id))) {
      await kc(
        '/admin/realms/ccwis/roles',
        { method: 'POST', body: JSON.stringify({ name: role.id, description: role.name }) },
        token,
      );
      const realmRole = await kc(`/admin/realms/ccwis/roles/${encodeURIComponent(role.id)}`, {}, token);
      await kc(
        `/admin/realms/ccwis/users/${found.id}/role-mappings/realm`,
        { method: 'POST', body: JSON.stringify([{ id: realmRole.id, name: realmRole.name }]) },
        token,
      );
    }
  }
  return ids;
}

/** Realms imported before the audience mapper existed get it added here. */
async function ensureAudienceMapper(token) {
  for (const clientId of ['ccwis-web', 'ccwis-portal', INTERFACE_CLIENT, MOBILE_CLIENT]) {
    const [client] = await kc(`/admin/realms/ccwis/clients?clientId=${clientId}`, {}, token);
    if (!client) continue;
    const mappers = await kc(`/admin/realms/ccwis/clients/${client.id}/protocol-mappers/models`, {}, token);
    if (mappers.some((m) => m.name === 'ccwis-api-audience')) continue;
    await kc(
      `/admin/realms/ccwis/clients/${client.id}/protocol-mappers/models`,
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'ccwis-api-audience',
          protocol: 'openid-connect',
          protocolMapper: 'oidc-audience-mapper',
          config: {
            'included.custom.audience': 'ccwis-api',
            'access.token.claim': 'true',
            'id.token.claim': 'false',
          },
        }),
      },
      token,
    );
  }
}

/** Synthetic provider read model rows: [external id, name, type, licence status, capacity]. */
const PROVIDERS = [
  ['SYN-PRV-001', 'SYN Kinship Home Aspen', 'kin-home', 'provisional', 2],
  ['SYN-PRV-002', 'SYN Foster Home Birch', 'foster-home', 'licensed', 3],
  ['SYN-PRV-003', 'SYN Foster Home Cedar', 'foster-home', 'licensed', 2],
  ['SYN-PRV-004', 'SYN Group Home Delta', 'group-home', 'licensed', 8],
  ['SYN-PRV-005', 'SYN Residential Centre Elm', 'residential', 'licensed', 16],
  ['SYN-PRV-006', 'SYN Independent Living Fir', 'independent-living', 'licensed', 4],
  // Increment 23: a second relative home, used by the live removal walk (capacity is enforced).
  ['SYN-PRV-007', 'SYN Kinship Home Willow', 'kin-home', 'provisional', 3],
  // Increment 232: the out-of-home walk's public resource home (two siblings per run, so room for many runs).
  ['SYN-PRV-020', 'SYN Aspen Family Home', 'foster-home', 'licensed', 40],
];

/**
 * Increment 232: the B6 provider fields (increment 250) and search attributes of providers the live
 * walks place with, until the provider product's sync sends them. Synthetic values; the phone is in
 * the fictitious 555-01xx range. Set once (a provider that already has a phone is left alone).
 */
const PROVIDER_DETAILS = {
  'SYN-PRV-020': {
    phone: '555-010-0120',
    organizationName: 'SYN Family Services Agency',
    primaryWorker: 'SYN Licensing Co-ordinator',
    programName: 'SYN Resource Home Program',
    preferred: true,
    category: 'resource-home',
    searchAttributes: {
      sector: 'public',
      agencyOffice: 'Demo County',
      placementStructures: ['regular-foster-care', 'pre-finalized-adoptive-home'],
      serviceTypes: ['counseling', 'child-care'],
    },
  },
};

async function seedDatabase(subjects) {
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  const q = (sql, params = []) => client.query(sql, params);
  const agency = env.TENANT_AGENCY_ID;
  try {
    await q('BEGIN');
    await q('SET LOCAL ROLE ccwis_app');
    await q(`SELECT set_config('app.tenant_id', $1, true)`, [agency]);
    await q(
      `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
       VALUES ($1, 'Demo County', 'county', 'America/Chicago', $2, $2)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
      [agency, SYSTEM],
    );
    const roleIds = {};
    for (const r of [...model.roles, ...SYSTEM_ROLES, ...DEV_ROLES]) {
      const { rows } = await q(
        `INSERT INTO authz.role (id, agency_id, key, name, portal, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5)
         ON CONFLICT (agency_id, key) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [agency, r.id, r.name, r.id.startsWith('portal-'), SYSTEM],
      );
      roleIds[r.id] = rows[0].id;
      const grants = [
        ...(r.grants ??
          (r.id === 'admin' ? ADMIN_GRANTS : (ROLE_GRANTS[r.id] ?? [['platform.session.read', 'read']]))),
        ...(DEV_MOBILE_GRANTS[r.id] ?? []),
      ];
      for (const [key, level] of grants) {
        await q(
          `INSERT INTO authz.role_permission (id, agency_id, role_id, permission_key, level, created_by, updated_by)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5) ON CONFLICT (role_id, permission_key) DO NOTHING`,
          [agency, roleIds[r.id], key, level, SYSTEM],
        );
      }
    }
    const unitIds = {};
    for (const [key, parentKey, level, name] of ORG_UNITS) {
      const parentId = parentKey ? unitIds[parentKey] : null;
      const found = await q(
        `SELECT id FROM platform.org_unit WHERE name = $1 AND level = $2 AND parent_id IS NOT DISTINCT FROM $3 AND deleted_at IS NULL`,
        [name, level, parentId],
      );
      unitIds[key] =
        found.rows[0]?.id ??
        (
          await q(
            `INSERT INTO platform.org_unit (id, agency_id, parent_id, level, name, created_by, updated_by)
             VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5) RETURNING id`,
            [agency, parentId, level, name, SYSTEM],
          )
        ).rows[0].id;
    }
    for (const [i, u] of USERS.entries()) {
      const { rows } = await q(
        `INSERT INTO authz.app_user (id, agency_id, subject, display_name, email, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5)
         ON CONFLICT (agency_id, subject) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
        [agency, subjects[u.username], u.name, `${u.username}@example.test`, SYSTEM],
      );
      await q(`UPDATE authz.app_user SET home_org_unit_id = $1 WHERE id = $2`, [unitIds[u.unit], rows[0].id]);
      // Increment 222 (Q12): a synthetic work phone in the fictitious 555-01xx range (supervisors with
      // an extension); kept when an administrator has already set one.
      await q(`UPDATE authz.app_user SET phone = $2, phone_extension = $3 WHERE id = $1 AND phone IS NULL`, [
        rows[0].id,
        `555-555-01${String(i + 1).padStart(2, '0')}`,
        u.roles.includes('casesup') ? '12' : null,
      ]);
      for (const roleKey of u.roles) {
        await q(
          `INSERT INTO authz.user_role (id, agency_id, user_id, role_id, effective_from, created_by, updated_by)
           SELECT gen_random_uuid(), $1, $2, $3, '2000-01-01', $4, $4
           WHERE NOT EXISTS (SELECT 1 FROM authz.user_role WHERE user_id = $2 AND role_id = $3)`,
          [agency, rows[0].id, roleIds[roleKey], SYSTEM],
        );
      }
    }
    // The provider interface's app user: its subject is the client's service account (Q56-2).
    {
      const { rows } = await q(
        `INSERT INTO authz.app_user (id, agency_id, subject, display_name, email, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, 'SYN Provider Interface (system)', $3, $4, $4)
         ON CONFLICT (agency_id, subject) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
        [agency, subjects[INTERFACE_CLIENT], 'provider-interface@example.test', SYSTEM],
      );
      await q(
        `INSERT INTO authz.user_role (id, agency_id, user_id, role_id, effective_from, created_by, updated_by)
         SELECT gen_random_uuid(), $1, $2, $3, '2000-01-01', $4, $4
         WHERE NOT EXISTS (SELECT 1 FROM authz.user_role WHERE user_id = $2 AND role_id = $3)`,
        [agency, rows[0].id, roleIds[PROVIDER_INTERFACE_ROLE], SYSTEM],
      );
    }
    // Synthetic providers until the provider product's adapter exists (increment 8, Q8-1).
    for (const [externalId, name, type, licence, capacity] of PROVIDERS) {
      await q(
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, county, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 'Demo County', $7, $7)
         ON CONFLICT (agency_id, external_id) DO NOTHING`,
        [agency, externalId, name, type, licence, capacity, SYSTEM],
      );
      // Increment 183 (FD 11 img37 Provider Address): a synthetic address until the provider interface sends one.
      await q(
        `UPDATE provider.provider_ref SET address = $3
         WHERE agency_id = $1 AND external_id = $2 AND address IS NULL`,
        [agency, externalId, `${Number(externalId.slice(-3))} SYN Provider Way, Synville, MN-55001`],
      );
      // Increment 189 (OOH-28 Search Provider): synthetic search attributes until the provider sync
      // sends them; alternate public and private so either Public/Private choice finds someone.
      const n = Number(externalId.slice(-3));
      await q(
        `UPDATE provider.provider_ref SET search_attributes = $3
         WHERE agency_id = $1 AND external_id = $2 AND (search_attributes IS NULL OR search_attributes = '{}'::jsonb)`,
        [
          agency,
          externalId,
          JSON.stringify({
            sector: n % 2 ? 'public' : 'private',
            zip: '55001', // the zip of the synthetic address above
            youngestAge: 0,
            oldestAge: 17,
            childCharacteristics: n % 2 ? ['sibling-group'] : [],
            bundledServices: n % 2 ? [] : ['respite'],
            ...PROVIDER_DETAILS[externalId]?.searchAttributes,
          }),
        ],
      );
      const details = PROVIDER_DETAILS[externalId];
      if (details)
        await q(
          `UPDATE provider.provider_ref SET phone = $3, organization_name = $4, primary_worker = $5,
             program_name = $6, preferred = $7, category = $8
           WHERE agency_id = $1 AND external_id = $2 AND phone IS NULL`,
          [
            agency,
            externalId,
            details.phone,
            details.organizationName,
            details.primaryWorker,
            details.programName,
            details.preferred,
            details.category,
          ],
        );
    }
    // Q38-1 (increment 56): synthetic households of the family homes, until the provider interface
    // sends them (AFCARS (e)(7)–(e)(18) and (h)(3)–(h)(12)).
    for (const [externalId] of PROVIDERS.filter(
      ([, , type]) => type === 'kin-home' || type === 'foster-home',
    )) {
      const home = externalId.slice(-3);
      await q(
        `UPDATE provider.provider_ref SET household_marital_status = 'married-couple'
         WHERE agency_id = $1 AND external_id = $2 AND household_marital_status IS NULL`,
        [agency, externalId],
      );
      for (const [position, given, sex, born] of [
        [1, 'SYN Caregiver A', 'f', '1979-03-03'],
        [2, 'SYN Caregiver B', 'm', '1977-07-07'],
      ])
        await q(
          `INSERT INTO provider.provider_member (id, agency_id, provider_ref_id, external_id, caregiver_position, given_name,
             family_name, birth_date, sex, races, ethnicity, tribal_membership, from_on, created_by, updated_by)
           SELECT gen_random_uuid(), $1, p.id, $2, $3, $4, $5, $6, $7, ARRAY['white'], 'not-hispanic', 'no', '2010-01-01', $8, $8
           FROM provider.provider_ref p WHERE p.agency_id = $1 AND p.external_id = $9
           ON CONFLICT (agency_id, provider_ref_id, external_id) DO NOTHING`,
          [
            agency,
            `SYN-PM-${home}-${position}`,
            position,
            given,
            `SYN Home ${home}`,
            born,
            sex,
            SYSTEM,
            externalId,
          ],
        );
      // Increment 269 (GAP1-18): a synthetic SSN per caregiver for the guardianship identity block.
      await q(
        `UPDATE provider.provider_member m SET ssn = 'SYN00' || $3 || m.caregiver_position
         FROM provider.provider_ref p
         WHERE p.id = m.provider_ref_id AND p.agency_id = $1 AND p.external_id = $2 AND m.ssn IS NULL`,
        [agency, externalId, home],
      );
    }
    await q('COMMIT');
  } catch (err) {
    await q('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

/**
 * Increment 224 (intake redesign): Demo County's Useful links, synthetic placeholders on example.org.
 * The product ships `ui.useful-links` empty (the card is hidden); this adds the dev tenant's own
 * version as a promoted agency change package, the way an administrator would, once. A version an
 * administrator already changed is kept.
 */
const DEMO_USEFUL_LINKS = [
  ['Screening guidelines', 'https://example.org/screening-guidelines', 'local_library'],
  ['Policy and procedures', 'https://example.org/policy', 'topic'],
  ['Forms and templates', 'https://example.org/forms', 'file_present'],
  ['Training and resources', 'https://example.org/training', 'school'],
];

async function seedUsefulLinks() {
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  const q = (sql, params = []) => client.query(sql, params);
  const agency = env.TENANT_AGENCY_ID;
  try {
    await q('BEGIN');
    await q('SET LOCAL ROLE ccwis_app');
    await q(`SELECT set_config('app.tenant_id', $1, true)`, [agency]);
    const { rows: objects } = await q(
      `SELECT id FROM config.configuration_object WHERE type = 'rule' AND key = 'ui.useful-links'`,
    );
    const objectId = objects[0]?.id;
    if (!objectId) {
      await q('ROLLBACK');
      return 'no ui.useful-links table (provision first)';
    }
    const { rows: versions } = await q(
      `SELECT id, version_no, status, payload FROM config.configuration_version
       WHERE object_id = $1 ORDER BY version_no DESC`,
      [objectId],
    );
    const current = versions.find((v) => v.status === 'effective');
    if (current && (current.payload?.rules ?? []).length) {
      await q('ROLLBACK');
      return 'kept (already configured)';
    }
    const payload = {
      ...(current?.payload ?? {
        key: 'ui.useful-links',
        hitPolicy: 'COLLECT',
        inputs: ['card'],
        outputs: ['label', 'url', 'icon'],
      }),
      rules: DEMO_USEFUL_LINKS.map(([label, url, icon], i) => ({
        id: `demo-${i + 1}`,
        when: [{ any: true }],
        then: { label, url, icon },
      })),
    };
    const today = `(now() AT TIME ZONE 'America/Chicago')::date`;
    const { rows: pkg } = await q(
      `INSERT INTO config.change_package (id, agency_id, title, status, workflow_version, submitted_by, submitted_at,
         approved_by, approved_at, approval_note, promoted_at, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'Demo County useful links (synthetic, seed-dev)', 'promoted', 1, $2, now(),
         $2, now(), 'Development seed', now(), $2, $2) RETURNING id`,
      [agency, SYSTEM],
    );
    await q(
      `INSERT INTO config.configuration_version (id, agency_id, object_id, change_package_id, version_no, status,
         effective_from, payload, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'effective', ${today}, $5, $6, $6)`,
      [agency, objectId, pkg[0].id, (versions[0]?.version_no ?? 0) + 1, JSON.stringify(payload), SYSTEM],
    );
    if (current)
      await q(
        `UPDATE config.configuration_version SET status = 'retired', effective_to = ${today}, updated_by = $2,
           updated_at = now() WHERE id = $1`,
        [current.id, SYSTEM],
      );
    await q('COMMIT');
    return `${DEMO_USEFUL_LINKS.length} links`;
  } catch (err) {
    await q('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

/**
 * Increment 70: the browser uploads straight to the local object store, so the dev bucket allows
 * the web app's origin (local only; production buckets are configured in Terraform).
 */
async function objectStoreCors() {
  if (!env.S3_ENDPOINT || !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(env.S3_ENDPOINT)) return;
  const apiRequire = createRequire(join(root, 'apps/api/package.json'));
  const { S3Client, PutBucketCorsCommand } = apiRequire('@aws-sdk/client-s3');
  const client = new S3Client({
    region: 'us-east-1',
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: env.S3_ACCESS_KEY ?? '', secretAccessKey: env.S3_SECRET_KEY ?? '' },
  });
  await client.send(
    new PutBucketCorsCommand({
      Bucket: env.S3_BUCKET || 'ccwis-documents',
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: ['http://localhost:4200'],
            AllowedMethods: ['GET', 'PUT'],
            AllowedHeaders: ['*'],
            MaxAgeSeconds: 600,
          },
        ],
      },
    }),
  );
}

await objectStoreCors();
const subjects = await keycloakUsers();
await seedDatabase(subjects);
// Product-default configuration (workflows, rules, forms, code tables) through the API's provisioning CLI.
execFileSync(process.execPath, [`--env-file=${ENV_FILE}`, 'apps/api/dist/cli/provision.js'], {
  cwd: root,
  stdio: 'inherit',
});
console.log(`seed-dev: Demo County useful links: ${await seedUsefulLinks()}`);
console.log(
  `seed-dev: agency, ${model.roles.length} roles, users ${USERS.map((u) => u.username).join(', ')} (password: DEV_USER_PASSWORD in ${ENV_FILE})`,
);
