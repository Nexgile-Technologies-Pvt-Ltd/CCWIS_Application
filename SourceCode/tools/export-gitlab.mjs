#!/usr/bin/env node
// GitLab code export (product owner 2026-11-03): the code goes to a second repository with its own
// history, and documents never go there: no docs/ folder, no Markdown or office files. Every
// Bitbucket commit carries docs/, so the export never shares history with this repository; each run
// copies one commit's code into a separate export repository as one new commit.
//
// Usage:
//   node tools/export-gitlab.mjs --dry-run [--ref <commit>]          list what would be excluded
//   node tools/export-gitlab.mjs --to <export-repo> [--ref <commit>] copy, verify and commit (no push)
//   node tools/export-gitlab.mjs --verify <export-repo>              fail if a document is tracked there
//   node tools/export-gitlab.mjs --install-hook <export-repo>        pre-push hook that runs --verify
//
// The export repository is an ordinary clone of the GitLab repository; pushing stays a separate,
// deliberate `git push` from it, and the pre-push hook blocks a push that carries a document.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Rules, in order; the first match excludes the path. `README.md` at the root is the one kept Markdown file. */
const RULES = [
  { name: 'docs/ folder', test: (p) => p === 'docs' || p.startsWith('docs/') },
  {
    name: 'Claude guidance (CLAUDE.md, .claude/)',
    test: (p) => /(^|\/)CLAUDE\.md$/i.test(p) || p.startsWith('.claude/'),
  },
  { name: 'Markdown documents', test: (p) => /\.(md|mdx|markdown)$/i.test(p) && p !== 'README.md' },
  {
    name: 'Office, PDF and text documents',
    test: (p) => /\.(pdf|docx?|dotx?|xlsx?|xlsm|pptx?|potx?|odt|ods|odp|rtf|txt|csv|vsdx?)$/i.test(p),
  },
  { name: 'Video and recordings', test: (p) => /\.(mp4|mov|avi|mkv|webm|wmv)$/i.test(p) },
];

const excludedBy = (path) => RULES.find((r) => r.test(path))?.name;

/** The root README links into docs/, so the export replaces it with build steps only. */
const README_RULE = 'Root README (replaced by a build-only README)';
const README = `# CCWIS platform

A configurable Comprehensive Child Welfare Information System product for state, county and tribal
agencies. This repository holds the code only.

## Build

Prerequisites: Node 22.12+ (see \`.nvmrc\`), pnpm 9 (\`corepack enable\`), Docker.

\`\`\`bash
pnpm install
pnpm build && pnpm lint && pnpm typecheck && pnpm test
cp .env.example .env        # then set local passwords in .env
pnpm dev:stack              # PostgreSQL, Keycloak, OpenSearch, S3 store, Redpanda
pnpm db:migrate
pnpm test:integration       # with DATABASE_URL from .env exported
\`\`\`

Generated sources (\`**/generated/**\`, theme tokens, the Keycloak realm) are committed; they are
regenerated in the source repository. All data in every non-production environment is synthetic.
`;
const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });

function partition(ref) {
  const files = git(['ls-tree', '-r', '--name-only', '-z', ref], { cwd: root }).split('\0').filter(Boolean);
  const keep = [];
  const drop = new Map([...RULES.map((r) => [r.name, []]), [README_RULE, []]]);
  for (const f of files) {
    const rule = f === 'README.md' ? README_RULE : excludedBy(f);
    if (rule) drop.get(rule).push(f);
    else keep.push(f);
  }
  return { files, keep, drop };
}

function verify(repo) {
  const tracked = git(['ls-files', '-z'], { cwd: repo }).split('\0').filter(Boolean);
  // Every path any commit of the branch has ever held, not only the current tree: a push carries history.
  const hasHead = git(['rev-parse', '--verify', '-q', 'HEAD'], {
    cwd: repo,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  const history = hasHead
    ? git(['log', '--format=', '--name-only', '-z', 'HEAD'], { cwd: repo }).split(/[\0\n]/)
    : [];
  const bad = [...new Set([...tracked, ...history].filter(Boolean))].filter(excludedBy);
  if (bad.length) {
    console.error(
      `export-gitlab: ${bad.length} document file(s) are tracked in ${repo}; nothing may be pushed:`,
    );
    for (const f of bad.slice(0, 50)) console.error(`  ${f} (${excludedBy(f)})`);
    process.exit(1);
  }
  console.log(`export-gitlab: verified ${tracked.length} tracked files in ${repo}; no documents.`);
}

function exportTo(repo, ref) {
  if (!existsSync(join(repo, '.git')))
    throw new Error(`${repo} is not a git repository (clone the GitLab repository first)`);
  if (git(['status', '--porcelain'], { cwd: repo }).trim())
    throw new Error(`${repo} has uncommitted changes`);
  const sha = git(['rev-parse', ref], { cwd: root }).trim();
  const { keep, files } = partition(sha);
  // Empty the export work tree (everything but .git), then check the kept files out of this
  // repository's object store into it, through a throwaway index so this checkout is untouched.
  for (const entry of readdirSync(repo))
    if (entry !== '.git') rmSync(join(repo, entry), { recursive: true, force: true });
  const tmp = join(repo, '.git', 'export-gitlab');
  mkdirSync(tmp, { recursive: true });
  const list = join(tmp, 'pathspec');
  writeFileSync(list, keep.join('\0') + '\0');
  git(['--work-tree', repo, 'checkout', sha, '--pathspec-from-file', list, '--pathspec-file-nul'], {
    cwd: root,
    env: { ...process.env, GIT_INDEX_FILE: join(tmp, 'index') },
  });
  writeFileSync(join(repo, 'README.md'), README);
  git(['add', '-A'], { cwd: repo });
  verify(repo);
  if (!git(['status', '--porcelain'], { cwd: repo }).trim()) {
    console.log(`export-gitlab: ${sha.slice(0, 12)} has no code changes since the last export.`);
    return;
  }
  const subject = git(['log', '-1', '--format=%s', sha], { cwd: root }).trim();
  git(
    [
      'commit',
      '-q',
      '-m',
      `${subject}\n\nExported from ${sha.slice(0, 12)} without documents (tools/export-gitlab.mjs).`,
    ],
    {
      cwd: repo,
    },
  );
  console.log(
    `export-gitlab: committed ${keep.length} of ${files.length} files from ${sha.slice(0, 12)}; push with \`git push\` from ${repo}.`,
  );
}

function installHook(repo) {
  const hook = join(repo, '.git', 'hooks', 'pre-push');
  const script = join(root, 'tools', 'export-gitlab.mjs').replace(/\\/g, '/');
  writeFileSync(hook, `#!/bin/sh\nexec node "${script}" --verify "$(git rev-parse --show-toplevel)"\n`, {
    mode: 0o755,
  });
  console.log(`export-gitlab: pre-push hook installed in ${repo}.`);
}

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const ref = opt('--ref') ?? 'HEAD';

if (args.includes('--dry-run')) {
  const { files, keep, drop } = partition(ref);
  console.log(`export-gitlab dry run of ${git(['rev-parse', '--short=12', ref], { cwd: root }).trim()}`);
  console.log(
    `  tracked files: ${files.length}; exported: ${keep.length}; excluded: ${files.length - keep.length}`,
  );
  for (const [rule, paths] of drop) {
    console.log(`\n  ${rule}: ${paths.length}`);
    const shown =
      rule === 'docs/ folder' ? [...new Set(paths.map((p) => p.split('/').slice(0, 2).join('/')))] : paths;
    for (const p of shown)
      console.log(
        `    ${p}${rule === 'docs/ folder' ? `/ (${paths.filter((x) => x.startsWith(p + '/')).length || 1})` : ''}`,
      );
  }
  const top = new Map();
  for (const f of keep) top.set(f.split('/')[0], (top.get(f.split('/')[0]) ?? 0) + 1);
  console.log('\n  exported by top-level path:');
  for (const [k, n] of [...top].sort((a, b) => b[1] - a[1])) console.log(`    ${k}: ${n}`);
} else if (opt('--verify')) verify(resolve(opt('--verify')));
else if (opt('--install-hook')) installHook(resolve(opt('--install-hook')));
else if (opt('--to')) exportTo(resolve(opt('--to')), ref);
else {
  console.error(
    'usage: export-gitlab.mjs --dry-run | --to <repo> | --verify <repo> | --install-hook <repo> [--ref <commit>]',
  );
  process.exit(2);
}
