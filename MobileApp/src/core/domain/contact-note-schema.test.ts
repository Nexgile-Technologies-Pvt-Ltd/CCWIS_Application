import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CpsContactBody, ServiceContactBody, RichNote } from './contact-note-schema';

/**
 * MOB-VIS-01, MOB-VIS-02 (Project Documentation §9.4): the app's copy of the contact-note schemas
 * must stay identical to the CCWIS server source. Comments and whitespace are ignored; the export
 * keyword on the CPS body is allowed (the server exports it too).
 */
const SRC = join(__dirname, '../../../../SourceCode/apps/api/src');
const app = readFileSync(join(__dirname, 'contact-note-schema.ts'), 'utf8');

function normalise(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\s+/g, '');
}

function marked(name: string): string {
  // `\r?` so a Windows checkout (CRLF) reads the markers as well.
  const m = new RegExp(`// copy:${name} begin\\r?\\n([\\s\\S]*?)// copy:${name} end`).exec(app);
  if (!m?.[1]) throw new Error(`marker ${name} missing`);
  return normalise(m[1]);
}

function serverSlice(file: string, from: string, to: string): string {
  const text = readFileSync(join(SRC, file), 'utf8');
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`could not find ${from} in ${file}`);
  return normalise(text.slice(start, end));
}

describe('MOB-VIS-02 contact-note schemas are exact copies of the CCWIS server source', () => {
  it('rich note blocks (common/contact-note.ts)', () => {
    expect(marked('rich-note')).toBe(
      serverSlice('common/contact-note.ts', 'const Span = z', '/** The plain text of a rich note'),
    );
  });

  it('travel, other persons and notes extras (common/contact-note.ts)', () => {
    expect(marked('extras')).toBe(
      serverSlice('common/contact-note.ts', 'const name = z.string()', 'export interface ContactNoteInput'),
    );
  });

  it('service-case ContactBody and ReviseBody (casework contact.controller.ts)', () => {
    expect(marked('service-body')).toBe(
      serverSlice('modules/casework/internal/contact.controller.ts', 'const ContactBody = z', 'const PinBody'),
    );
  });

  it('CPS ContactBody (investigation-contact-notes.controller.ts)', () => {
    expect(marked('cps-body').replace('exportconstCpsContactBody', 'exportconstContactBody')).toBe(
      serverSlice(
        'modules/investigation/internal/investigation-contact-notes.controller.ts',
        '/** A contact note on a CPS case',
        'const PinBody',
      ),
    );
  });
});

const person = '01936f5e-7d10-7aa0-b1c2-d3e4f5a6b7c8';

describe('MOB-VIS-01 the copied schemas accept and refuse what CCWIS does', () => {
  it('service case needs a purpose; CPS case does not', () => {
    const base = { type: 'home-visit', occurredAt: '2026-12-01T14:05:00-06:00', participantPersonIds: [person], narrative: 'Seen.' };
    expect(ServiceContactBody.safeParse(base).success).toBe(false);
    expect(ServiceContactBody.safeParse({ ...base, purposes: ['caseworker-visit'] }).success).toBe(true);
    expect(CpsContactBody.safeParse(base).success).toBe(true);
  });

  it('refuses a time without an offset and a code with capitals', () => {
    const base = { type: 'home-visit', participantPersonIds: [person], narrative: 'x', purposes: ['safety-check'] };
    expect(CpsContactBody.safeParse({ ...base, occurredAt: '2026-12-01T14:05:00' }).success).toBe(false);
    expect(CpsContactBody.safeParse({ ...base, occurredAt: '2026-12-01T14:05:00Z', type: 'Home' }).success).toBe(false);
  });

  it('rich notes are structured blocks, never HTML fields', () => {
    expect(RichNote.safeParse({ blocks: [{ type: 'p', lines: [[{ text: 'a', b: true }]] }] }).success).toBe(true);
    expect(RichNote.safeParse({ blocks: [{ type: 'p', lines: [[{ text: 'a', html: '<b>' }]] }] }).success).toBe(false);
  });
});
