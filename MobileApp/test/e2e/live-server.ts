import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * The stand-in CCWIS as its own process, from test/stand-in-ccwis/src/main.ts, on a free port
 * with its own data file. End-to-end tests talk to it over real HTTP (sockets, headers, redirects,
 * dropped connections), the way the app on a phone does.
 */
const APP_ROOT = resolve(__dirname, '../..');
// Node itself with tsx's loader (not the tsx wrapper), so a kill reaches the server process.
const TSX_LOADER = join(APP_ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs');

export interface LiveServer {
  origin: string;
  port: number;
  dataFile: string;
  /** Everything the server printed (its request log). */
  log: string[];
  /** GET or POST a test switch under /__stand-in (API contract §12). */
  admin<T = unknown>(path: string, body?: object): Promise<T>;
  /** Stops the process (SIGTERM) and waits for it to exit. Data is kept for `start`. */
  stop(): Promise<void>;
  /** Kills the process at once (SIGKILL), as a crash would. */
  kill(): Promise<void>;
  /** Starts the process again on the same port and data file. */
  start(): Promise<void>;
  /** Stops it and deletes its data. */
  dispose(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => ok(port));
    });
  });
}

export async function startLiveServer(): Promise<LiveServer> {
  const dir = mkdtempSync(join(tmpdir(), 'ccwis-e2e-'));
  const dataFile = join(dir, 'state.json');
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const log: string[] = [];
  let child: ChildProcess | null = null;

  const launch = () =>
    new Promise<void>((ok, fail) => {
      const p = spawn(process.execPath, ['--import', `file://${TSX_LOADER}`, 'test/stand-in-ccwis/src/main.ts'], {
        cwd: APP_ROOT,
        env: { ...process.env, STAND_IN_CCWIS_PORT: String(port), STAND_IN_CCWIS_DATA: dataFile },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child = p;
      let ready = false;
      const timer = setTimeout(() => fail(new Error(`stand-in CCWIS did not start:\n${log.join('\n')}`)), 30_000);
      const onData = (b: Buffer) => {
        for (const line of b.toString().split('\n')) if (line.trim()) log.push(line);
        if (!ready && log.some((l) => l.startsWith(`Stand-in CCWIS on port ${port}`))) {
          ready = true;
          clearTimeout(timer);
          ok();
        }
      };
      p.stdout!.on('data', onData);
      p.stderr!.on('data', onData);
      p.once('exit', (code) => {
        if (!ready) {
          clearTimeout(timer);
          fail(new Error(`stand-in CCWIS exited with ${code}:\n${log.join('\n')}`));
        }
      });
    });

  const halt = (signal: NodeJS.Signals) =>
    new Promise<void>((ok) => {
      const p = child;
      child = null;
      if (!p || p.exitCode !== null) return ok();
      p.once('exit', () => ok());
      p.kill(signal);
    });

  await launch();

  return {
    origin,
    port,
    dataFile,
    log,
    async admin<T>(path: string, body?: object): Promise<T> {
      const res = await fetch(`${origin}/__stand-in${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return (await res.json()) as T;
    },
    async stop() {
      // The server saves 200 ms after a change; let it finish so a restart sees the same data.
      await new Promise((r) => setTimeout(r, 400));
      await halt('SIGTERM');
    },
    kill: () => halt('SIGKILL'),
    start: launch,
    async dispose() {
      await halt('SIGKILL');
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A synthetic user's id and display name, from the server's summary. */
export interface Summary {
  users: { username: string; displayName: string; roles: string[] }[];
  cases: { kind: 'cps' | 'service'; id: string; caseNumber: string; label: string; version: number; status: string; worker: string | null }[];
  contacts: number;
  devices: { deviceId: string; platform: string; status: string; user: string | null }[];
  documents: { id: string; fileName: string; complete: boolean }[];
  switches: Record<string, unknown>;
  minimumAppVersion: string;
}
