#!/usr/bin/env node
// Increment 262: seeds a tenant pack (tenants/<pack>/) into the agency named by TENANT_AGENCY_ID in
// the env file: the agency, organisation units with codes (state, regions, counties, teams), the
// product roles plus the pack's tenant roles, the synthetic staff in Keycloak and the database, the
// product-default configuration (apps/api/dist/cli/provision.js; run `pnpm build` first) and the
// branding logo from the file named by the pack's logo variable (kept outside the repository), and
// (increment 289) the pack's synthetic placement providers.
//
//   SEED_ENV_FILE=.env.missouri node tools/seed-tenant-pack.mjs missouri
//   SEED_ENV_FILE=.env.missouri node tools/seed-tenant-pack.mjs missouri --providers-only
//   SEED_ENV_FILE=.env.missouri node tools/seed-tenant-pack.mjs missouri --settings-only
//
// --providers-only (increment 289) adds the pack's providers to an agency already seeded from the
// pack, and nothing else: no Keycloak, provisioning, branding or settings (so no Keycloak tunnel).
// --settings-only applies the pack's settings the same way (e.g. after a settings change in the pack).
//
// Idempotent. Local or tunnelled targets only, as tools/seed-dev.mjs. It refuses an agency id that
// already belongs to another agency (a pack never changes another tenant's data). Reads secrets from
// the env file (DATABASE_URL, TENANT_AGENCY_ID, KEYCLOAK_ADMIN, KEYCLOAK_ADMIN_PASSWORD,
// DEV_USER_PASSWORD) and never prints them.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planPack, readPack, withSettings } from './tenant-pack.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'db/package.json'));
const pg = require('pg');
const packName = process.argv[2];
const providersOnly = process.argv[3] === '--providers-only';
const settingsOnly = process.argv[3] === '--settings-only';
if (!packName || (process.argv[3] && !providersOnly && !settingsOnly))
  throw new Error('Usage: node tools/seed-tenant-pack.mjs <pack> [--providers-only | --settings-only]');

const ENV_FILE = process.env.SEED_ENV_FILE || '.env';
const env = Object.fromEntries(
  readFileSync(join(root, ENV_FILE), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
for (const k of providersOnly || settingsOnly
  ? ['DATABASE_URL', 'TENANT_AGENCY_ID']
  : ['DATABASE_URL', 'TENANT_AGENCY_ID', 'KEYCLOAK_ADMIN', 'KEYCLOAK_ADMIN_PASSWORD', 'DEV_USER_PASSWORD'])
  if (!env[k]) throw new Error(`${k} is missing in ${ENV_FILE}`);
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(env.DATABASE_URL))
  throw new Error('Only a local or tunnelled database');
const KC = process.env.SEED_KEYCLOAK_URL || 'http://localhost:8080';
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(KC)) throw new Error('Only a local or tunnelled Keycloak');

const SYSTEM = '00000000-0000-7000-8000-000000000000';
const model = JSON.parse(readFileSync(join(root, 'docs/inputs/phase4/src/data/model2.json'), 'utf8'));
const { ROLE_GRANTS } = await import(pathToFileURL(join(root, 'packages/model/dist/index.js')).href);
const plan = planPack(readPack(root, packName), model.roles, ROLE_GRANTS);
const agencyId = env.TENANT_AGENCY_ID;

/** The logo as a data URL, from the file the pack's variable names (environment or env file); null when unset. */
function logoDataUrl() {
  const variable = plan.branding?.logoFileVariable;
  const file = variable ? (process.env[variable] ?? env[variable]) : undefined;
  if (!file) return null;
  if (!existsSync(file)) throw new Error(`${variable} names a file that does not exist`);
  const type = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
  }[extname(file).toLowerCase()];
  if (!type) throw new Error(`${variable}: use a PNG, JPEG, WebP or SVG file`);
  const bytes = readFileSync(file);
  if (bytes.length > 64 * 1024) throw new Error(`${variable}: the logo is larger than 64 KB`);
  return `data:${type};base64,${bytes.toString('base64')}`;
}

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
  const ids = {};
  for (const u of plan.users) {
    const [first, ...rest] = u.name.split(' ');
    const created = await kc(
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
    if (created?.created)
      await kc(
        `/admin/realms/ccwis/users/${found.id}/reset-password`,
        {
          method: 'PUT',
          body: JSON.stringify({ type: 'password', value: env.DEV_USER_PASSWORD, temporary: false }),
        },
        token,
      );
    ids[u.username] = found.id;
  }
  return ids;
}

async function inTenant(work) {
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  const q = (sql, params = []) => client.query(sql, params);
  try {
    await q('BEGIN');
    await q('SET LOCAL ROLE ccwis_app');
    await q(`SELECT set_config('app.tenant_id', $1, true)`, [agencyId]);
    const result = await work(q);
    await q('COMMIT');
    return result;
  } catch (err) {
    await q('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

/** A pack never takes over another agency: the id must be new or already this pack's agency. */
async function checkAgency() {
  const existing = await inTenant((q) => q('SELECT name FROM platform.agency WHERE id = $1', [agencyId]));
  const name = existing.rows[0]?.name;
  if (name && name !== plan.agency.name)
    throw new Error(
      `TENANT_AGENCY_ID belongs to another agency; refusing to seed the ${packName} pack into it`,
    );
}

async function seedDatabase(subjects) {
  return inTenant(async (q) => {
    const { agency } = plan;
    await q(
      `INSERT INTO platform.agency (id, name, type, time_zone, state_fips, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       ON CONFLICT (id) DO UPDATE SET time_zone = EXCLUDED.time_zone, state_fips = EXCLUDED.state_fips`,
      [agencyId, agency.name, agency.type, agency.timeZone, agency.stateFips, SYSTEM],
    );
    const roleIds = {};
    for (const r of plan.roles) {
      const { rows } = await q(
        `INSERT INTO authz.role (id, agency_id, key, name, portal, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5)
         ON CONFLICT (agency_id, key) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [agencyId, r.key, r.name, r.key.startsWith('portal-'), SYSTEM],
      );
      roleIds[r.key] = rows[0].id;
      for (const [key, level] of r.grants)
        await q(
          `INSERT INTO authz.role_permission (id, agency_id, role_id, permission_key, level, created_by, updated_by)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5) ON CONFLICT (role_id, permission_key) DO NOTHING`,
          [agencyId, roleIds[r.key], key, level, SYSTEM],
        );
    }
    const unitIds = {};
    for (const u of plan.units) {
      const parentId = u.parentKey ? unitIds[u.parentKey] : null;
      const found = await q(
        `SELECT id FROM platform.org_unit
         WHERE level = $1 AND deleted_at IS NULL AND (code = $2 OR (name = $3 AND parent_id IS NOT DISTINCT FROM $4))`,
        [u.level, u.code, u.name, parentId],
      );
      if (found.rows[0]) {
        unitIds[u.key] = found.rows[0].id;
        await q(`UPDATE platform.org_unit SET code = $2 WHERE id = $1 AND code IS DISTINCT FROM $2`, [
          unitIds[u.key],
          u.code,
        ]);
      } else
        unitIds[u.key] = (
          await q(
            `INSERT INTO platform.org_unit (id, agency_id, parent_id, level, name, code, created_by, updated_by)
             VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $6) RETURNING id`,
            [agencyId, parentId, u.level, u.name, u.code, SYSTEM],
          )
        ).rows[0].id;
    }
    for (const u of plan.users) {
      const { rows } = await q(
        `INSERT INTO authz.app_user (id, agency_id, subject, display_name, email, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5)
         ON CONFLICT (agency_id, subject) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
        [agencyId, subjects[u.username], u.name, `${u.username}@example.test`, SYSTEM],
      );
      await q(`UPDATE authz.app_user SET home_org_unit_id = $1 WHERE id = $2`, [unitIds[u.unit], rows[0].id]);
      for (const key of u.roles)
        await q(
          `INSERT INTO authz.user_role (id, agency_id, user_id, role_id, effective_from, created_by, updated_by)
           SELECT gen_random_uuid(), $1, $2, $3, '2000-01-01', $4, $4
           WHERE NOT EXISTS (SELECT 1 FROM authz.user_role WHERE user_id = $2 AND role_id = $3)`,
          [agencyId, rows[0].id, roleIds[key], SYSTEM],
        );
    }
    return Object.keys(unitIds).length;
  });
}

/** The tenant branding setting: the logo file's image and the pack's alt text (kept when no file is given). */
async function seedBranding() {
  const logo = logoDataUrl();
  if (!logo) return 'no logo file given (the header shows the agency name)';
  await inTenant((q) =>
    q(
      `UPDATE platform.agency SET logo_data_url = $2, logo_alt = $3, updated_by = $4, updated_at = now() WHERE id = $1`,
      [agencyId, logo, plan.branding.logoAlt, SYSTEM],
    ),
  );
  return `logo set (${Math.round((logo.length * 3) / 4 / 1024)} KB), alt "${plan.branding.logoAlt}"`;
}

/**
 * Missouri RFP: the pack's settings (e.g. ui.layout default-theme) as agency versions of the product
 * tables, in one promoted change package named after the pack, effective today in the agency's time
 * zone. Being agency versions, later product releases keep them (ADR-0011). Idempotent: a table that
 * already has the pack's values is left alone.
 */
async function seedSettings() {
  if (!plan.settings.length) return 'none';
  return inTenant(async (q) => {
    const changed = [];
    let pkg = null;
    for (const { key, values } of plan.settings) {
      const current = (
        await q(
          `SELECT v.id, v.version_no, v.payload, o.id AS object_id FROM config.configuration_object o
             JOIN config.configuration_version v ON v.object_id = o.id AND v.status = 'effective'
            WHERE o.type = 'rule' AND o.key = $1 ORDER BY v.version_no DESC LIMIT 1`,
          [key],
        )
      ).rows[0];
      if (!current) throw new Error(`${key} has no effective product version (provision first)`);
      const next = withSettings(current.payload, values);
      if (JSON.stringify(next) === JSON.stringify(current.payload)) continue;
      pkg ??= (
        await q(
          `INSERT INTO config.change_package (id, agency_id, title, status, workflow_version, submitted_by,
             submitted_at, approved_by, approved_at, approval_note, promoted_at, created_by, updated_by)
           VALUES (gen_random_uuid(), $1, $2, 'promoted', 1, $3, now(), $3, now(), $4, now(), $3, $3) RETURNING id`,
          [agencyId, `Tenant pack ${packName}`, SYSTEM, 'Tenant pack seed (tools/seed-tenant-pack.mjs)'],
        )
      ).rows[0].id;
      const today = (await q(`SELECT (now() AT TIME ZONE $1)::date AS d`, [plan.agency.timeZone])).rows[0].d;
      await q(
        `UPDATE config.configuration_version SET status = 'retired', effective_to = $2, updated_by = $3, updated_at = now() WHERE id = $1`,
        [current.id, today, SYSTEM],
      );
      await q(
        `INSERT INTO config.configuration_version (id, agency_id, object_id, change_package_id, version_no, status,
           effective_from, payload, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 'effective', $5, $6, $7, $7)`,
        [agencyId, current.object_id, pkg, current.version_no + 1, today, JSON.stringify(next), SYSTEM],
      );
      changed.push(
        `${key} (${Object.entries(values)
          .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`)
          .join(', ')})`,
      );
    }
    return changed.length ? changed.join('; ') : 'already set';
  });
}

/**
 * Increment 289: the pack's synthetic placement providers (provider read model) and the caregivers of
 * its family homes, as tools/seed-dev.mjs does for Demo County, until the provider product sends them.
 * Inserted once; fields an administrator or the provider sync already filled are left alone.
 */
async function seedProviders() {
  if (!plan.providers.length) return 'none';
  return inTenant(async (q) => {
    let added = 0;
    for (const p of plan.providers) {
      const { rowCount } = await q(
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, county,
           created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $8)
         ON CONFLICT (agency_id, external_id) DO NOTHING`,
        [agencyId, p.externalId, p.name, p.type, p.licenceStatus, p.capacity, p.county, SYSTEM],
      );
      added += rowCount;
      await q(
        `UPDATE provider.provider_ref SET address = COALESCE(address, $3),
           search_attributes = CASE WHEN search_attributes = '{}'::jsonb THEN $4::jsonb ELSE search_attributes END
         WHERE agency_id = $1 AND external_id = $2`,
        [agencyId, p.externalId, p.address, JSON.stringify(p.searchAttributes)],
      );
      await q(
        `UPDATE provider.provider_ref SET phone = $3, organization_name = $4, primary_worker = $5, program_name = $6,
           preferred = $7, category = $8
         WHERE agency_id = $1 AND external_id = $2 AND phone IS NULL`,
        [
          agencyId,
          p.externalId,
          p.phone,
          p.organizationName,
          p.primaryWorker,
          p.programName,
          p.preferred,
          p.category,
        ],
      );
      if (!p.members.length) continue;
      await q(
        `UPDATE provider.provider_ref SET household_marital_status = 'married-couple'
         WHERE agency_id = $1 AND external_id = $2 AND household_marital_status IS NULL`,
        [agencyId, p.externalId],
      );
      for (const m of p.members)
        await q(
          `INSERT INTO provider.provider_member (id, agency_id, provider_ref_id, external_id, caregiver_position, given_name,
             family_name, birth_date, sex, races, ethnicity, tribal_membership, ssn, from_on, created_by, updated_by)
           SELECT gen_random_uuid(), $1, r.id, $2, $3, $4, $5, $6, $7, ARRAY['white'], 'not-hispanic', 'no', $8,
             '2010-01-01', $9, $9
           FROM provider.provider_ref r WHERE r.agency_id = $1 AND r.external_id = $10
           ON CONFLICT (agency_id, provider_ref_id, external_id) DO NOTHING`,
          [
            agencyId,
            m.externalId,
            m.position,
            m.givenName,
            m.familyName,
            m.birthDate,
            m.sex,
            m.ssn,
            SYSTEM,
            p.externalId,
          ],
        );
    }
    return `${plan.providers.length} (${added} new)`;
  });
}

await checkAgency();
if (providersOnly || settingsOnly) {
  const exists = await inTenant((q) => q('SELECT 1 FROM platform.agency WHERE id = $1', [agencyId]));
  if (!exists.rowCount) throw new Error(`Seed the ${packName} pack first (the agency does not exist)`);
  if (providersOnly) console.log(`seed-tenant-pack ${packName}: providers: ${await seedProviders()}`);
  else console.log(`seed-tenant-pack ${packName}: settings: ${await seedSettings()}`);
  process.exit(0);
}
const subjects = await keycloakUsers();
const unitCount = await seedDatabase(subjects);
execFileSync(process.execPath, [`--env-file=${ENV_FILE}`, 'apps/api/dist/cli/provision.js'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, TENANT_AGENCY_ID: agencyId },
});
console.log(
  `seed-tenant-pack ${packName}: ${plan.agency.name}, ${unitCount} units, ${plan.roles.length} roles`,
);
console.log(
  `seed-tenant-pack ${packName}: ${plan.users.length} users (password: DEV_USER_PASSWORD in ${ENV_FILE})`,
);
console.log(`seed-tenant-pack ${packName}: branding: ${await seedBranding()}`);
console.log(`seed-tenant-pack ${packName}: settings: ${await seedSettings()}`);
console.log(`seed-tenant-pack ${packName}: providers: ${await seedProviders()}`);
