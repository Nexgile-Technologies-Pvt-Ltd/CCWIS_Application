import { createServer, type IncomingMessage } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname } from 'node:path';
import { StandInServer } from './server';
import type { StandInState } from './state';

/**
 * The stand-in CCWIS as its own process, for the end-to-end tests (test/e2e/live-server.ts starts it
 * on a free port with a data file of its own) and the device tests (maestro/ci/start-stand-in-ccwis.sh,
 * port 4400). It is not part of the app or of the development setup: the app is developed and run against the CCWIS API (SourceCode, module
 * `mobile`). Listens on all interfaces like a real server.
 */
const PORT = Number(process.env['STAND_IN_CCWIS_PORT'] ?? 4400);
// The test that starts this process names the data file (a temporary directory of its own).
const DATA = process.env['STAND_IN_CCWIS_DATA'];
if (!DATA) throw new Error('STAND_IN_CCWIS_DATA is not set: this process is started by the automated tests only.');

let state: StandInState | undefined;
if (existsSync(DATA)) state = JSON.parse(readFileSync(DATA, 'utf8')) as StandInState;

let timer: NodeJS.Timeout | null = null;
const save = () => {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    mkdirSync(dirname(DATA), { recursive: true });
    writeFileSync(`${DATA}.tmp`, JSON.stringify(server.state));
    renameSync(`${DATA}.tmp`, DATA);
  }, 200);
};

const server = new StandInServer({ ...(state ? { state } : {}), onChange: save });
if (!state) save();

function readBody(req: IncomingMessage): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

createServer(async (req, res) => {
  const body = await readBody(req);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k.toLowerCase()] = v;
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `localhost:${PORT}`}`);
  const out = await server.handle({ method: req.method ?? 'GET', url, headers, body });
  if (out.drop) {
    req.socket.destroy();
    return;
  }
  const h: Record<string, string> = { ...(out.headers ?? {}) };
  let payload: string | Uint8Array | undefined;
  if (out.body === undefined) payload = undefined;
  else if (typeof out.body === 'string' || out.body instanceof Uint8Array) payload = out.body;
  else {
    payload = JSON.stringify(out.body);
    h['content-type'] = 'application/json';
  }
  res.writeHead(out.status, h);
  res.end(payload);
  const line = `${new Date().toISOString()} ${req.method} ${url.pathname} ${out.status}`;
  console.log(line);
}).listen(PORT, '0.0.0.0', () => {
  const addrs = Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
  console.log(`Stand-in CCWIS on port ${PORT}`);
  console.log(`  Android emulator: http://10.0.2.2:${PORT}`);
  console.log(`  iOS simulator:    http://localhost:${PORT}`);
  for (const a of addrs) console.log(`  Same network:     http://${a}:${PORT}`);
  console.log('  Synthetic users: worker1, worker2, supervisor1 (password: field-demo)');
});
