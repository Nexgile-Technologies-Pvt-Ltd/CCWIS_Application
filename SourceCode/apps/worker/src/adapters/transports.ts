import {
  type DeliveryReceipt,
  type OutboundEnvelope,
  PermanentDeliveryError,
  type ResolvedEndpoint,
  safeFileName,
  type Transport,
  type TransportKind,
} from '@ccwis/engine-interfaces';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

const sha256 = (data: string) => createHash('sha256').update(data, 'utf8').digest('hex');

/**
 * The `file` transport (increment 166): writes the message to a local drop folder named by the
 * deployment (`ADAPTER_FILE_ROOT/<endpoint>/<agency>/[subfolder]`). Atomic (temporary file, then
 * rename). Idempotent: the same content under the same name is a success; different content under
 * a name already there is refused, never overwritten. Optionally writes a manifest beside it.
 */
export class FileTransport implements Transport {
  readonly kind = 'file' as const;

  async deliver(endpoint: ResolvedEndpoint, e: OutboundEnvelope): Promise<DeliveryReceipt> {
    const root = resolve(endpoint.location);
    const subfolder =
      typeof e.settings['subfolder'] === 'string' ? safeFileName(e.settings['subfolder']) : '';
    const folder = resolve(root, safeFileName(e.agencyId), subfolder);
    if (!folder.startsWith(root + sep))
      throw new PermanentDeliveryError('The folder is outside the endpoint.');
    const name = safeFileName(e.fileName);
    const target = join(folder, name);
    // why: the folder is under the deployment's endpoint root and the name is sanitised above.
    /* eslint-disable security/detect-non-literal-fs-filename */
    await mkdir(folder, { recursive: true });
    const existing = await readFile(target, 'utf8').catch(() => null);
    if (existing !== null) {
      if (sha256(existing) === e.sha256) return { reference: name };
      throw new PermanentDeliveryError(`A different file named ${name} is already in the folder.`);
    }
    const temporary = join(folder, `.${name}.${e.messageId}.part`);
    await writeFile(temporary, e.body, { encoding: 'utf8', flag: 'w' });
    await rename(temporary, target);
    if (e.settings['writeManifest'] === true) {
      const manifest = { messageId: e.messageId, adapterId: e.adapterId, fileName: name, sha256: e.sha256 };
      await writeFile(`${target}.manifest.json`, JSON.stringify(manifest, null, 2), 'utf8');
    }
    /* eslint-enable security/detect-non-literal-fs-filename */
    return { reference: name };
  }
}

/** One call to the mock partner, as a test sees it. */
export interface MockHttpCall {
  readonly endpoint: string;
  readonly idempotencyKey: string;
  readonly sha256: string;
  readonly hasToken: boolean;
}

/**
 * The `mock-http` transport (tests only; no network): records calls, answers with an
 * acknowledgement, and can be told to fail a number of times or to refuse. Like a well-behaved
 * partner it dedupes on the idempotency key.
 */
export class MockHttpTransport implements Transport {
  readonly kind = 'mock-http' as const;
  readonly calls: MockHttpCall[] = [];
  private readonly acknowledged = new Map<string, string>();
  failNext = 0;
  refuse = false;

  async deliver(endpoint: ResolvedEndpoint, e: OutboundEnvelope): Promise<DeliveryReceipt> {
    this.calls.push({
      endpoint: endpoint.location,
      idempotencyKey: e.idempotencyKey,
      sha256: e.sha256,
      hasToken: Object.keys(endpoint.secrets).length > 0,
    });
    if (this.refuse) throw new PermanentDeliveryError('422 the partner refused the message');
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error('503 synthetic partner unavailable');
    }
    const seen = this.acknowledged.get(e.idempotencyKey);
    if (seen) return { reference: seen };
    const ack = `SYN-ACK-${this.acknowledged.size + 1}`;
    this.acknowledged.set(e.idempotencyKey, ack);
    return { reference: ack };
  }

  /** Deliveries the partner accepted (deduplicated). */
  get accepted(): number {
    return this.acknowledged.size;
  }
}

/** Transports by kind. A kind without an implementation (http, sftp until D-8) is refused. */
export class TransportRegistry {
  private readonly byKind = new Map<TransportKind, Transport>();

  constructor(transports: readonly Transport[]) {
    for (const t of transports) this.byKind.set(t.kind, t);
  }

  get(kind: string): Transport {
    const t = this.byKind.get(kind as TransportKind);
    if (!t) throw new PermanentDeliveryError(`The ${kind} transport is not available in this release.`);
    return t;
  }
}
