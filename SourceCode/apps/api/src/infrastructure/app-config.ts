import { z } from 'zod';

/**
 * Deployment configuration from the environment (secrets are injected at runtime from Secrets
 * Manager; never committed). Product behaviour is configuration data, not environment variables.
 */
const AppConfigSchema = z.object({
  DATABASE_URL: z.string().min(1),
  /** ADR-0001: one installation per agency; the deployment names its tenant. */
  TENANT_AGENCY_ID: z.string().uuid(),
  OIDC_ISSUER: z.string().url(),
  /**
   * Where to fetch the realm's signing keys when that differs from the public issuer, e.g. the
   * in-cluster Keycloak service (docs/plans/aws-deployment-plan.md). Tokens are still checked
   * against OIDC_ISSUER.
   */
  OIDC_JWKS_URL: z.string().url().optional(),
  OIDC_AUDIENCE: z.string().min(1).default('ccwis-api'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-gov-west-1'),
  S3_BUCKET: z.string().default('ccwis-documents'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  // Increment 68: the virus scanner (D-2 deferred). none leaves uploads pending; dev-skip is for
  // local development only and is refused outside it.
  DOCUMENT_SCANNER: z.enum(['none', 'dev-skip', 'clamav']).default('none'),
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().int().default(3310),
  OPENSEARCH_URL: z.string().url().optional(),
  /** Increment 136 (F3): the S3 bucket (Object Lock enabled) the daily audit export writes to. */
  AUDIT_EXPORT_BUCKET: z.string().optional(),
  /**
   * Amazon OpenSearch Service: requests are signed with the pod's IAM role (SigV4) when the region
   * is set; the local OpenSearch container needs neither (docs/plans/aws-deployment-plan.md).
   */
  OPENSEARCH_AWS_REGION: z.string().optional(),
  /**
   * Increment 164: the event stream the search indexer follows (cli/search-indexer.ts), as the
   * worker's outbox publisher; with the region set (Amazon MSK), IAM authentication.
   */
  KAFKA_BROKERS: z.string().optional(),
  KAFKA_AWS_REGION: z.string().optional(),
  /**
   * Key for the encrypted AFCARS child record number (Technical Bulletin 21; increment 57): from
   * Secrets Manager; changing it changes every record number, so it is kept for the agency's life.
   */
  AFCARS_RECORD_KEY: z.string().min(32).optional(),
  // Increment 71 (D-6): encrypts vendor tax ids; Secrets Manager when deployed.
  VENDOR_TIN_KEY: z.string().min(32).optional(),
  /**
   * CCWIS Field mobile app (technical documentation §7): encrypts the copy of a refused device
   * command kept in the sync exception queue; Secrets Manager when deployed. Not set, the queue
   * records the refusal without the copy (the device keeps the item).
   */
  MOBILE_EXCEPTION_KEY: z.string().min(32).optional(),
  /**
   * CCWIS Field mobile app, worker safety (C14; MOB-SAFE-01): how often each API instance looks for
   * visits past their expected end with no check-out, to alert the supervisor. 0 turns it off (an
   * instance that should not run it). Every instance may run it: each visit is alerted once.
   */
  MOBILE_SAFETY_SWEEP_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
  /**
   * Address lookup (platform/address-lookup): the Geoapify key (Secrets Manager when deployed). Not
   * set, the forms show no address search and addresses are typed as before.
   */
  // Empty (compose passes ${GEOAPIFY_API_KEY:-} when it is not set) counts as not set.
  GEOAPIFY_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  /** Provider requests allowed per day and API instance, kept under the provider's free plan (3,000). */
  /**
   * Where suggestions are ranked from ("longitude,latitude", e.g. the agency's state centre), so a
   * part-typed street finds local addresses first; others still show.
   */
  ADDRESS_LOOKUP_NEAR: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z
      .string()
      .regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/)
      .optional(),
  ),
  ADDRESS_LOOKUP_DAILY_LIMIT: z.coerce.number().int().min(0).default(2500),
  /**
   * C19 (CCWIS Field mobile app): look up where the people's addresses are, and draw the map of
   * clients' homes, with the same provider and key. Off by default: sending the agency's stored
   * addresses to the provider is the agency's decision (technical documentation §10, C19).
   */
  ADDRESS_GEOCODING: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;
export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = AppConfigSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid or missing configuration: ${fields}`);
  }
  return parsed.data;
}
