import { createServer, type Server } from 'node:net';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { ClamAvScanner, clamdVerdict } from './scanner.js';

/** A fake clamd: reads INSTREAM chunks, answers OK unless the file contains the marker. */
function fakeClamd(marker: string): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((socket) => {
      let data = Buffer.alloc(0);
      socket.on('data', (d) => {
        data = Buffer.concat([data, d]);
        // The stream ends with a zero-length chunk.
        if (data.length >= 4 && data.subarray(data.length - 4).readUInt32BE() === 0) {
          const found = data.toString('latin1').includes(marker);
          socket.end(found ? 'stream: Synthetic-Test-Signature FOUND\0' : 'stream: OK\0');
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0 });
    });
  });
}

describe('ClamAV scanner (increment 68)', () => {
  let server: Server | null = null;
  afterEach(() => server?.close());

  it('reads the clamd reply', () => {
    expect(clamdVerdict('stream: OK\0')).toBe('clean');
    expect(clamdVerdict('stream: Eicar-Signature FOUND\0')).toBe('infected');
    expect(clamdVerdict('INSTREAM size limit exceeded. ERROR')).toBe('failed');
  });

  it('streams the file to clamd and returns its verdict', async () => {
    const fake = await fakeClamd('SYN-INFECTED');
    server = fake.server;
    const scanner = new ClamAvScanner('127.0.0.1', fake.port, 5_000);
    expect(await scanner.scan(Readable.from([Buffer.from('SYN synthetic letter')]))).toBe('clean');
    expect(await scanner.scan(Readable.from([Buffer.from('SYN-INFECTED payload')]))).toBe('infected');
  });

  it('fails closed when clamd cannot be reached', async () => {
    const scanner = new ClamAvScanner('127.0.0.1', 1, 2_000);
    expect(await scanner.scan(Readable.from([Buffer.from('SYN')]))).toBe('failed');
  });
});
