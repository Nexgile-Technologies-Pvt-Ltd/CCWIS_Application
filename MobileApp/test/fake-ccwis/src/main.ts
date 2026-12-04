import { createServer, type IncomingMessage } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { FakeServer } from './server';
import type { FakeState } from './state';

/**
 * `npm run fake-server` (API contract §12). Listens on all interfaces so an emulator (10.0.2.2) or a
 * phone on the same network can reach it. Data is saved to fake-server/data/state.json and survives
 * restarts; `npm run fake-server:reset` starts fresh.
 */
const PORT = Number(process.env['FAKE_CCWIS_PORT'] ?? 4400);
// FAKE_CCWIS_DATA lets the end-to-end tests run their own server without touching the developer's data.
const DATA = process.env['FAKE_CCWIS_DATA'] ?? join(__dirname, '..', 'data', 'state.json');

if (process.argv.includes('--reset') && existsSync(DATA)) rmSync(DATA);

let state: FakeState | undefined;
if (existsSync(DATA)) state = JSON.parse(readFileSync(DATA, 'utf8')) as FakeState;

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

const server = new FakeServer({ ...(state ? { state } : {}), onChange: save });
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
  console.log(`Fake CCWIS server on port ${PORT}`);
  console.log(`  Android emulator: http://10.0.2.2:${PORT}`);
  console.log(`  iOS simulator:    http://localhost:${PORT}`);
  for (const a of addrs) console.log(`  Same network:     http://${a}:${PORT}`);
  console.log('  Synthetic users: worker1, worker2, supervisor1 (password: field-demo)');
});
