#!/usr/bin/env node
// Increment 194: the product shows generic CCWIS names, never the names of one state's system
// (product owner 2026-11-03: "always go with generic CCWIS names"). This guard fails when a
// user-facing string in the scanned sources carries a forbidden term.
//
// What it reads: string literals, template literals and JSX text in .ts/.mjs/.js files, text
// (outside comments) in .html files and string values in .json files. Comments and code
// identifiers are never read, so a comment that cites a source (the CJAMS video matrix, COMAR)
// and an identifier such as `RemovalCjams` pass. A string that looks like a key, an id or a path
// (lower case, no spaces: `safe-c-decision`, `cina`, `case.ldss`) also passes: keys stay stable.
//
// Allow-list: put `generic-names: allow <reason>` in a comment on the same line or on the line
// before (for example the US state code table, which names Maryland as one of the states).
// Spec files are not user-facing and are not scanned.
//
// Usage: node tools/check-generic-names.mjs [--list]   (also `pnpm check:names`)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const ts = require('typescript');

/** The user-facing sources (increment 194 scope). */
const SOURCES = [
  'apps/web/src',
  'apps/portal/src',
  'apps/api/src',
  'apps/worker/src',
  'apps/portal-api/src',
  'packages/model/src/defaults',
  'packages/design',
  'tools/seed-dev.mjs',
  'tools/seed-scenarios-dev.mjs',
  'tools/scenarios',
  'tools/screens.config.json',
];
const SKIP_DIRS = new Set(['node_modules', 'dist', '.angular', 'coverage', 'test-results']);
const SKIP_FILE = /\.(spec|int\.spec|test)\.(ts|mjs|js)$|\.d\.ts$/;
const EXTENSIONS = /\.(ts|mjs|js|html|json)$/;

/** Forbidden terms: Maryland's system, agencies, instruments, courts, law and places. */
export const FORBIDDEN = [
  ['MD THINK', /\bMD ?THINK\b/i],
  ['CJAMS', /\bCJAMS\b/i],
  ['Maryland', /\bMaryland\b/i],
  ['MD (the state)', /\bMD\b/],
  ['LDSS', /\bLDSS\b/i],
  ['Local Department of Social Services', /Local Department of Social Services/i],
  ['COMAR', /\bCOMAR\b/i],
  ['CINA', /\bCINA\b/i],
  ['MFIRA', /\bMFIRA\b/i],
  ['Family Risk (Re)Assessment (Maryland)', /\bMaryland Family Risk/i],
  ['SAFE-C', /\bSAFE-C\b/i],
  ['DHS-nnn form id', /\bDHS[- ]?\d{2,}/i],
  ['DHS (Maryland wording)', /\bDHS (Legacy|worker)\b/i],
  ['DJS', /\bDJS\b/],
  ['DSS', /\bDSS\b/],
  ['FIA / FIP (Maryland family investment)', /\bFIA\b|\bFIP\b|Family Investment/],
  ['IHFS', /\bIHFS\b/],
  ['CARES (Maryland eligibility system)', /\bCARES verified\b/i],
  ['OAH', /\bOAH\b/],
  ['Court of Special Appeals', /Court of Special Appeals/i],
  ['Court of Appeals', /\bCourt of Appeals\b/i],
  [
    'Maryland statute citation',
    /\b(Md\.|Fam\. Law|Courts (and|&) Jud(icial)?\.? Proc|Hum(an)? Serv(ices)?\.? Art)/i,
  ],
  ['Baltimore', /\bBaltimore\b/i],
  [
    'Maryland place',
    /\b(Anne Arundel|Prince George's|Queen Anne's|St\. Mary's County|Wicomico|Allegany|Harford|Annapolis)\b/i,
  ],
  ['SailPoint', /\bSail ?Point\b/i],
  ['D365', /\bD365\b/i],
  ['PADS (one state’s newborn screening form)', /\bPADS\b/],
  ['SILA', /\bSILA\b/],
  ['Ready By 21', /\bReady By 21\b/i],
];

const KEY_LIKE = /^[a-z0-9._:/@#$?=&{}[\]*+-]*$/;
const ALLOW = /generic-names:\s*allow/;

function* walk(path) {
  const abs = join(root, path);
  let st;
  try {
    st = statSync(abs);
  } catch {
    return;
  }
  if (st.isFile()) {
    if (EXTENSIONS.test(abs) && !SKIP_FILE.test(abs)) yield abs;
    return;
  }
  for (const name of readdirSync(abs)) {
    if (SKIP_DIRS.has(name)) continue;
    yield* walk(join(path, name));
  }
}

/** The user-facing text runs of a file: [{ text, line }]. */
function texts(file, source) {
  if (file.endsWith('.html')) return htmlTexts(source, 1);
  if (file.endsWith('.json')) return jsonTexts(source);
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out = [];
  const visit = (node) => {
    switch (node.kind) {
      case ts.SyntaxKind.StringLiteral:
      case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
      case ts.SyntaxKind.TemplateHead:
      case ts.SyntaxKind.TemplateMiddle:
      case ts.SyntaxKind.TemplateTail:
      case ts.SyntaxKind.JsxText: {
        // Import specifiers are module paths, not text.
        if (node.parent && ts.isImportDeclaration(node.parent)) break;
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        const text = node.text ?? '';
        // An inline Angular template: drop HTML comments and keep line numbers.
        out.push(...(text.includes('<') ? htmlTexts(text, line) : [{ text, line }]));
        break;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function htmlTexts(source, firstLine) {
  const stripped = source.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  return stripped.split('\n').map((text, i) => ({ text, line: firstLine + i }));
}

function jsonTexts(source) {
  const lines = source.split('\n');
  const out = [];
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/"((?:[^"\\]|\\.)*)"\s*(?=[,\]}]|$)/g)) out.push({ text: m[1], line: i + 1 });
  });
  return out;
}

export function scan() {
  const findings = [];
  for (const src of SOURCES) {
    for (const file of walk(src)) {
      const source = readFileSync(file, 'utf8');
      const lines = source.split('\n');
      for (const { text, line } of texts(file, source)) {
        if (KEY_LIKE.test(text.trim())) continue;
        if (ALLOW.test(lines[line - 1] ?? '') || ALLOW.test(lines[line - 2] ?? '')) continue;
        for (const [term, re] of FORBIDDEN) {
          if (re.test(text)) {
            findings.push({ file: relative(root, file).split(sep).join('/'), line, term, text: text.trim() });
          }
        }
      }
    }
  }
  return findings;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const findings = scan();
  for (const f of findings) {
    console.error(`${f.file}:${f.line}  ${f.term}  ${JSON.stringify(f.text.slice(0, 160))}`);
  }
  if (findings.length) {
    console.error(
      `\n${findings.length} user-facing string(s) name one state's system. Use the generic CCWIS name ` +
        '(docs/briefs/increment-194.md); for a state-specific instrument or law make the label a configurable ' +
        'code table or decision-table label. A string that must stay: add "generic-names: allow <reason>" in a comment.',
    );
    process.exit(1);
  }
  console.log('check-generic-names: no state-specific names in user-facing sources');
}
