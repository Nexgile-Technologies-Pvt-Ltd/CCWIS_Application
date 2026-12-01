import { PermanentDeliveryError, type ResolvedEndpoint } from '@ccwis/engine-interfaces';

/** Resolves a secret by its reference (`env:NAME`, `sm:path`) at delivery time only. */
export interface SecretResolver {
  resolve(ref: string): Promise<string>;
}

/**
 * Environment secrets (local and tests). `sm:` references need the Secrets Manager resolver, which
 * a deployment provides with its pod role (Q166-3); until then they are refused, never guessed.
 */
export class EnvSecretResolver implements SecretResolver {
  constructor(private readonly env: Readonly<Record<string, string | undefined>> = process.env) {}

  async resolve(ref: string): Promise<string> {
    if (ref.startsWith('env:')) {
      const value = this.env[ref.slice(4)];
      if (!value) throw new PermanentDeliveryError(`The secret ${ref} is not set.`);
      return value;
    }
    throw new PermanentDeliveryError(`No Secrets Manager resolver is configured for ${ref}.`);
  }
}

/** Where a named endpoint lives in this deployment: never in the database or the configuration. */
export interface EndpointDirectory {
  locate(transport: string, endpointName: string): string;
}

/**
 * The deployment's endpoints from its environment: a `file` endpoint is a folder under
 * `ADAPTER_FILE_ROOT`; a `mock-http` endpoint is a synthetic name. Other transports read
 * `ADAPTER_ENDPOINT_<NAME>` when a release implements them.
 */
export class EnvEndpointDirectory implements EndpointDirectory {
  constructor(private readonly env: Readonly<Record<string, string | undefined>> = process.env) {}

  locate(transport: string, endpointName: string): string {
    if (transport === 'file') {
      const root = this.env['ADAPTER_FILE_ROOT'];
      if (!root) throw new PermanentDeliveryError('ADAPTER_FILE_ROOT is not set for the file transport.');
      return `${root.replace(/[\\/]+$/, '')}/${endpointName}`;
    }
    if (transport === 'mock-http') return `mock://${endpointName}`;
    const key = `ADAPTER_ENDPOINT_${endpointName.toUpperCase().replace(/-/g, '_')}`;
    const location = this.env[key];
    if (!location)
      throw new PermanentDeliveryError(`The endpoint ${endpointName} is not configured (${key}).`);
    return location;
  }
}

export async function resolveEndpoint(
  directory: EndpointDirectory,
  secrets: SecretResolver,
  transport: string,
  endpointName: string,
  refs: Readonly<Record<string, string>>,
): Promise<ResolvedEndpoint> {
  const resolved: Record<string, string> = {};
  for (const [key, ref] of Object.entries(refs)) resolved[key] = await secrets.resolve(ref);
  return { name: endpointName, location: directory.locate(transport, endpointName), secrets: resolved };
}
