#!/usr/bin/env node
// Prints the .env for seeding the AWS dev environment (database direct on RDS, else through tunnels)
// (docs/runbooks/aws-dev-environment.md §3): the host's generated values from Parameter Store
// (/ccwis-dev/secrets/*, SecureString) with localhost tunnel addresses. Redirect it to .env.dev-aws
// (git-ignored); it contains secrets, so never paste it anywhere.
import { execFileSync } from 'node:child_process';

const prefix = process.env.DEV_PREFIX || 'ccwis-dev';
const region = process.env.AWS_REGION || 'us-east-1';
const aws = (...args) =>
  JSON.parse(execFileSync('aws', [...args, '--region', region, '--output', 'json'], { encoding: 'utf8' }));

const secrets = Object.fromEntries(
  aws('ssm', 'get-parameters-by-path', '--path', `/${prefix}/secrets/`, '--with-decryption').Parameters.map(
    (p) => [p.Name.split('/').pop(), p.Value],
  ),
);
const url = aws('ssm', 'get-parameter', '--name', `/${prefix}/public-url`).Parameter.Value;
const bucket = aws('ssm', 'get-parameter', '--name', `/${prefix}/documents-bucket`).Parameter.Value;
// The RDS database (infra/terraform/envs/dev-database), reached directly from an allowed address;
// without it, the host's own Postgres through the 5432 → 15432 tunnel.
let dbHost = null;
try {
  dbHost = aws('ssm', 'get-parameter', '--name', `/${prefix}/db-host`).Parameter.Value;
} catch {
  dbHost = null;
}
for (const k of [
  'POSTGRES_USER',
  'POSTGRES_PASSWORD',
  'POSTGRES_DB',
  'KEYCLOAK_ADMIN',
  'KEYCLOAK_ADMIN_PASSWORD',
  'TENANT_AGENCY_ID',
  'DEV_USER_PASSWORD',
])
  if (!secrets[k])
    throw new Error(`/${prefix}/secrets/${k} is missing: has the host finished its first boot?`);

const db = `postgres://${encodeURIComponent(secrets.POSTGRES_USER)}:${encodeURIComponent(secrets.POSTGRES_PASSWORD)}@${dbHost ? `${dbHost}:5432` : 'localhost:15432'}/${secrets.POSTGRES_DB}${dbHost ? '?sslmode=no-verify' : ''}`;
const lines = {
  DATABASE_URL: db,
  TENANT_AGENCY_ID: secrets.TENANT_AGENCY_ID,
  KEYCLOAK_ADMIN: secrets.KEYCLOAK_ADMIN,
  KEYCLOAK_ADMIN_PASSWORD: secrets.KEYCLOAK_ADMIN_PASSWORD,
  DEV_USER_PASSWORD: secrets.DEV_USER_PASSWORD,
  OIDC_ISSUER: `${url}/realms/ccwis`,
  S3_REGION: region,
  S3_BUCKET: bucket,
  AFCARS_RECORD_KEY: secrets.AFCARS_RECORD_KEY ?? '',
  VENDOR_TIN_KEY: secrets.VENDOR_TIN_KEY ?? '',
};
process.stdout.write(
  `# AWS dev environment (${url}), for seeding through tunnels. Secrets: keep local, never share.\n` +
    Object.entries(lines)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n') +
    '\n',
);
