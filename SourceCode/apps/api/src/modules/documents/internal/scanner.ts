import { connect } from 'node:net';
import type { Readable } from 'node:stream';

export type ScanVerdict = 'clean' | 'infected' | 'failed';

/**
 * Virus scanning of uploaded files (increment 68). Which scanner runs in GovCloud is deferred (D-2:
 * ClamAV in the cluster or a managed AWS service), so the pipeline talks to this port:
 * - `clamav`: a clamd daemon over TCP (INSTREAM);
 * - `dev-skip`: local development only, marks files clean without scanning, and says so;
 * - `none`: no scanner; files stay `pending` and cannot be downloaded or signed.
 */
export interface DocumentScanner {
  /** Recorded on the document: which engine decided. */
  readonly engine: string;
  /** Null when no scanner is configured: the document stays pending. */
  scan(file: Readable): Promise<ScanVerdict | null>;
}
export const DOCUMENT_SCANNER = Symbol('DOCUMENT_SCANNER');

export class NoScanner implements DocumentScanner {
  readonly engine = 'none';
  async scan(file: Readable): Promise<null> {
    file.resume();
    return null;
  }
}

export class DevSkipScanner implements DocumentScanner {
  readonly engine = 'dev-skip';
  async scan(file: Readable): Promise<ScanVerdict> {
    file.resume();
    return 'clean';
  }
}

/** clamd's INSTREAM protocol: zINSTREAM, then length-prefixed chunks, then a zero-length chunk. */
export class ClamAvScanner implements DocumentScanner {
  readonly engine = 'clamav';

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs = 60_000,
  ) {}

  scan(file: Readable): Promise<ScanVerdict> {
    return new Promise((resolve) => {
      let reply = '';
      let settled = false;
      const done = (v: ScanVerdict) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(v);
      };
      const socket = connect({ host: this.host, port: this.port }, () => {
        socket.write('zINSTREAM\0');
        file.on('data', (chunk: Buffer) => {
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.length);
          socket.write(size);
          socket.write(chunk);
        });
        file.on('end', () => socket.write(Buffer.alloc(4)));
        file.on('error', () => done('failed'));
      });
      socket.setTimeout(this.timeoutMs, () => done('failed'));
      socket.on('data', (d) => {
        reply += d.toString('utf8');
      });
      socket.on('end', () => done(clamdVerdict(reply)));
      socket.on('error', () => done('failed'));
    });
  }
}

/** "stream: OK" is clean; "stream: <name> FOUND" is infected; anything else failed. */
export function clamdVerdict(reply: string): ScanVerdict {
  const text = reply.replace(/\0/g, '').trim();
  if (/^stream: OK$/.test(text)) return 'clean';
  if (/^stream: .+ FOUND$/.test(text)) return 'infected';
  return 'failed';
}
