#!/usr/bin/env node
// Runs `ng build <args>` and makes sure the process ends once the build has finished.
//
// Since increment 214 the Angular application builder leaves its esbuild service child process
// running after a successful build: "Application bundle generation complete" and "Output location"
// are printed, but node never exits. A process-handle dump shows only stdout, stderr and the
// `esbuild --service` child. This hangs local builds, Nx, CI and the Docker image build. The root
// cause is still being investigated (see docs/briefs/build-hang-2026-11-05.md); until then this
// wrapper ends the build itself.
//
// Exit code: the builder's own code when it exits by itself. Otherwise, a short grace period after
// the output location is printed, then 0, or 1 if the builder reported an error.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(`${process.cwd()}/package.json`);
const ngBin = require.resolve('@angular/cli/bin/ng.js');
const GRACE_MS = 5000;

const child = spawn(process.execPath, [ngBin, 'build', ...process.argv.slice(2)], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { NG_CLI_ANALYTICS: 'false', ...process.env },
});

let failed = false;
let done = false;
const watch = (chunk, out) => {
  out.write(chunk);
  const text = chunk.toString();
  if (/Application bundle generation failed|\[ERROR\]|✘ \[ERROR\]/.test(text)) failed = true;
  if (!done && /Output location:/.test(text)) {
    done = true;
    setTimeout(() => {
      child.kill();
      process.exit(failed ? 1 : 0);
    }, GRACE_MS).unref();
  }
};
child.stdout.on('data', (c) => watch(c, process.stdout));
child.stderr.on('data', (c) => watch(c, process.stderr));
child.on('exit', (code, signal) => {
  if (done && signal) return; // ended by the wrapper after a finished build
  process.exit(code ?? 1);
});
