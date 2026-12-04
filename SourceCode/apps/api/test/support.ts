import { uuidv7 } from '@ccwis/db';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createLocalJWKSet, exportJWK, generateKeyPair, type JWK, SignJWT } from 'jose';
import pg from 'pg';
import type request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { applyRequestLimits } from '../src/bootstrap.js';
import { APP_CONFIG, type AppConfig, loadAppConfig } from '../src/infrastructure/app-config.js';
import { OidcTokenVerifier } from '../src/modules/platform/internal/oidc-token-verifier.js';
import { TOKEN_VERIFIER } from '../src/modules/platform/platform.api.js';
import { UnitOfWork } from '../src/infrastructure/unit-of-work.js';
import { PRODUCT_DEFAULTS_LOADER, type ProductDefaultsLoader } from '../src/modules/config/config.api.js';

/**
 * Builds the real application against PostgreSQL with a synthetic tenant. Tokens are signed with
 * a key pair generated per run and verified by the production verifier (only the key source differs).
 */
export const ISSUER = 'https://idp.synthetic.test/realms/ccwis';
const SYSTEM = '00000000-0000-7000-8000-000000000000';

export interface SyntheticUser {
  readonly id: string;
  readonly subject: string;
  readonly roles: readonly string[];
}

export interface TestTenant {
  readonly app: INestApplication;
  readonly agencyId: string;
  readonly pool: pg.Pool;
  token(user: SyntheticUser): Promise<string>;
  close(): Promise<void>;
}

export async function startTenant(
  roles: Record<string, readonly [string, string][]>,
  users: Record<string, readonly string[]>,
  options: {
    productDefaults?: boolean;
    config?: Readonly<Record<string, string>>;
    /** Increment 85: require the SDM tool before a CPS report is submitted (the product default). Off unless a test is about intake screening. */
    sdmRequired?: boolean;
    /** Increment 90: everyone on a CPS case confirmed before completion (product default). Off unless asked. */
    personsConfirmedRequired?: boolean;
    /** Increment 93: the CJAMS service-case closure checks (product default). Off unless asked. */
    closureChecksRequired?: boolean;
    /** Increment 148: the History Clearance Information before a CPS or RFS report is submitted (product default). Off unless asked. */
    historyClearanceRequired?: boolean;
    /**
     * Increment 226 (Q-2): the removal start date checklist blocks on legal custody and primary
     * citizenship too (product default). Off unless a test is about the checklist: other modules'
     * tests remove a child without recording court custody or citizenship first.
     */
    removalChecklistRequired?: boolean;
    /**
     * OOH Q-1 (2026-11-05): Case Connect needs an accepted Unsafe safety assessment by default. Test
     * tenants turn it off unless a test opts in, as most tests connect without recording one.
     */
    caseConnectUnsafeRequired?: boolean;
  } = {},
): Promise<TestTenant & { users: Record<string, SyntheticUser> }> {
  const url = process.env['DATABASE_URL'] ?? '';
  const agencyId = uuidv7();
  const pool = new pg.Pool({ connectionString: url });
  const created = await provision(pool, agencyId, roles, users);
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'synthetic', alg: 'RS256' };
  const config: AppConfig = loadAppConfig({
    DATABASE_URL: url,
    TENANT_AGENCY_ID: agencyId,
    OIDC_ISSUER: ISSUER,
    // A synthetic key for the tests only (increment 57).
    AFCARS_RECORD_KEY: 'synthetic-test-only-afcars-record-key',
    VENDOR_TIN_KEY: 'synthetic-test-only-vendor-tin-key-0001',
    ...options.config,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(TOKEN_VERIFIER)
    .useValue(new OidcTokenVerifier(ISSUER, 'ccwis-api', createLocalJWKSet({ keys: [jwk] })))
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  applyRequestLimits(app);
  await app.init();
  if (options.productDefaults) {
    const loader = app.get<ProductDefaultsLoader>(PRODUCT_DEFAULTS_LOADER);
    await app
      .get(UnitOfWork)
      .run({ agencyId, userId: SYSTEM, correlationId: 'test-provision' }, (tx) => loader.load(tx));
    // The agency switch intake.sdm-settings: tests of other modules submit CPS reports without SDM.
    if (!options.closureChecksRequired)
      await tenantQuery(
        pool,
        agencyId,
        // Increment 190: by rule id (v4 puts the per-case-type rows first).
        `UPDATE config.configuration_version v
            SET payload = jsonb_set(v.payload, '{rules}', (
              SELECT jsonb_agg(CASE WHEN e.r->>'id' IN ('persons-confirmed', 'service-logs-complete')
                                    THEN jsonb_set(e.r, '{then,value}', 'false') ELSE e.r END ORDER BY e.i)
                FROM jsonb_array_elements(v.payload->'rules') WITH ORDINALITY AS e(r, i)))
           FROM config.configuration_object o WHERE v.object_id = o.id AND o.key = 'casework.closure-settings'`,
      );
    if (!options.personsConfirmedRequired)
      await tenantQuery(
        pool,
        agencyId,
        `UPDATE config.configuration_version v SET payload = jsonb_set(v.payload, '{rules,0,then,value}', 'false')
         FROM config.configuration_object o WHERE v.object_id = o.id AND o.key = 'investigation.completion-settings'`,
      );
    if (!options.historyClearanceRequired)
      await tenantQuery(
        pool,
        agencyId,
        `UPDATE config.configuration_version v
            SET payload = jsonb_set(jsonb_set(v.payload, '{rules,0,then,historyClearanceRequired}', 'false'), '{rules,1,then,historyClearanceRequired}', 'false')
           FROM config.configuration_object o WHERE v.object_id = o.id AND o.key = 'intake.purpose-fields'`,
      );
    if (!options.sdmRequired)
      await tenantQuery(
        pool,
        agencyId,
        `UPDATE config.configuration_version v SET payload = jsonb_set(v.payload, '{rules,0,then,value}', 'false')
         FROM config.configuration_object o WHERE v.object_id = o.id AND o.key = 'intake.sdm-settings'`,
      );
    if (!options.removalChecklistRequired)
      await tenantQuery(
        pool,
        agencyId,
        `UPDATE config.configuration_version v
            SET payload = jsonb_set(v.payload, '{rules}', (
              SELECT jsonb_agg(CASE WHEN e.r->>'id' IN ('legal-custody', 'citizenship')
                                    THEN jsonb_set(e.r, '{then,blocking}', 'false') ELSE e.r END ORDER BY e.i)
                FROM jsonb_array_elements(v.payload->'rules') WITH ORDINALITY AS e(r, i)))
           FROM config.configuration_object o
          WHERE v.object_id = o.id AND o.key = 'casework.removal-start-checklist'`,
      );
    if (!options.caseConnectUnsafeRequired)
      await tenantQuery(
        pool,
        agencyId,
        `UPDATE config.configuration_version v
            SET payload = jsonb_set(v.payload, '{rules}', (
              SELECT jsonb_agg(jsonb_set(e.r, '{then,blocking}', 'false') ORDER BY e.i)
                FROM jsonb_array_elements(v.payload->'rules') WITH ORDINALITY AS e(r, i)))
           FROM config.configuration_object o
          WHERE v.object_id = o.id AND o.key = 'investigation.case-connect-prerequisites'`,
      );
  }
  return {
    app,
    agencyId,
    pool,
    users: created,
    token: (user) =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'RS256', kid: 'synthetic' })
        .setSubject(user.subject)
        .setIssuer(ISSUER)
        .setAudience('ccwis-api')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey),
    close: async () => {
      await app.close();
      await pool.end();
    },
  };
}

/** Creates the agency, roles with grants, and users holding roles, as ccwis_app under RLS. */
async function provision(
  pool: pg.Pool,
  agencyId: string,
  roles: Record<string, readonly [string, string][]>,
  users: Record<string, readonly string[]>,
): Promise<Record<string, SyntheticUser>> {
  const c = await pool.connect();
  const q = (sql: string, params: unknown[]) => c.query(sql, params);
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL ROLE ccwis_app');
    await q(`SELECT set_config('app.tenant_id', $1, true)`, [agencyId]);
    await q(
      `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by) VALUES ($1, 'SYN County Agency', 'county', 'America/Chicago', $2, $2)`,
      [agencyId, SYSTEM],
    );
    const roleIds: Record<string, string> = {};
    for (const [key, grants] of Object.entries(roles)) {
      roleIds[key] = uuidv7();
      await q(
        `INSERT INTO authz.role (id, agency_id, key, name, created_by, updated_by) VALUES ($1, $2, $3, $3, $4, $4)`,
        [roleIds[key], agencyId, key, SYSTEM],
      );
      for (const [permission, level] of grants) {
        await q(
          `INSERT INTO authz.role_permission (id, agency_id, role_id, permission_key, level, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $6)`,
          [uuidv7(), agencyId, roleIds[key], permission, level, SYSTEM],
        );
      }
    }
    const created: Record<string, SyntheticUser> = {};
    for (const [name, roleKeys] of Object.entries(users)) {
      const id = uuidv7();
      const subject = `syn-${name}-${id.slice(-8)}`;
      await q(
        `INSERT INTO authz.app_user (id, agency_id, subject, display_name, email, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $6)`,
        [id, agencyId, subject, `SYN ${name}`, `${subject}@example.test`, SYSTEM],
      );
      for (const roleKey of roleKeys) {
        await q(
          `INSERT INTO authz.user_role (id, agency_id, user_id, role_id, effective_from, created_by, updated_by) VALUES ($1, $2, $3, $4, '2000-01-01', $5, $5)`,
          [uuidv7(), agencyId, id, roleIds[roleKey], SYSTEM],
        );
      }
      created[name] = { id, subject, roles: roleKeys };
    }
    await c.query('COMMIT');
    return created;
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}

/** Reads rows for assertions, inside the tenant and as ccwis_app (so RLS applies to the test too). */
export async function tenantQuery<T extends pg.QueryResultRow>(
  pool: pg.Pool,
  agencyId: string,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL ROLE ccwis_app');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [agencyId]);
    const res = await c.query<T>(sql, params);
    await c.query('COMMIT');
    return res.rows;
  } finally {
    c.release();
  }
}

/**
 * Increment 142: puts a user in a unit as the administrator would, reading the user's version from
 * the staff list first (the home-unit PUT requires it as If-Match). `admin` holds the auth headers.
 */
export async function setHomeUnit(
  api: () => ReturnType<typeof request>,
  admin: Record<string, string>,
  userId: string,
  orgUnitId: string | null,
): Promise<void> {
  const staff = (await api().get('/api/v1/users/staff').set(admin).expect(200)).body as {
    id: string;
    version: number;
  }[];
  const user = staff.find((u) => u.id === userId);
  if (!user) throw new Error(`User ${userId} is not in the staff list`);
  await api()
    .put(`/api/v1/users/${userId}/home-unit`)
    .set({ ...admin, 'If-Match': String(user.version) })
    .send({ orgUnitId })
    .expect(200);
}

/**
 * Increment 150 (CJAMS contact notes): the fields `contacts.required-fields` requires beyond the
 * type, time, people and narrative: purpose (CPS cases), location, end time, initiated or received,
 * attempted or completed, and who the contact is about.
 */
export function noteFields(occurredAt: string, subjectPersonIds: readonly string[]) {
  return {
    occurredAt,
    locationCode: 'child-residence',
    endedAt: new Date(Date.parse(occurredAt) + 30 * 60_000).toISOString(),
    direction: 'initiated',
    completed: true,
    subjectPersonIds: [...subjectPersonIds],
  };
}
/** Increment 212: the keys of unmet prerequisites that hold completion (an optional one does not). */
export const unmetRequired = (prerequisites: { key: string; met: boolean; optional?: boolean }[]) =>
  prerequisites.filter((p) => !p.met && !p.optional).map((p) => p.key);
