import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * MOB-FORM-01, MOB-FORM-02, MOB-SIG-01, MOB-APPR-02: the request bodies the app sends are exact
 * copies of the CCWIS server source (the same rule as the contact-note schemas, Project Documentation
 * §9.4). Comments and whitespace are ignored.
 */
const SRC = join(__dirname, '../../../../../SourceCode/apps/api/src');

function normalise(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\s+/g, '');
}

function marked(file: string, name: string): string {
  const text = readFileSync(join(__dirname, file), 'utf8');
  // `\r?` so a Windows checkout (CRLF) reads the markers as well.
  const m = new RegExp(`// copy:${name} begin\\r?\\n([\\s\\S]*?)// copy:${name} end`).exec(text);
  if (!m?.[1]) throw new Error(`marker ${name} missing in ${file}`);
  return normalise(m[1]);
}

function serverSlice(file: string, from: string, to: string): string {
  const text = readFileSync(join(SRC, file), 'utf8');
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`could not find ${from} in ${file}`);
  return normalise(text.slice(start, end));
}

describe('request bodies are exact copies of the CCWIS server source', () => {
  it('MOB-FORM-01 FormAnswers (common/form-answers.ts)', () => {
    expect(marked('form-answers.ts', 'form-answers')).toBe(
      serverSlice('common/form-answers.ts', 'export const FormAnswers', 'export function withChildRow'),
    );
  });

  it('MOB-FORM-01 CPS assessment bodies (cps-assessments.controller.ts)', () => {
    expect(marked('assessment-cps.ts', 'cps-bodies')).toBe(
      serverSlice('modules/investigation/internal/cps-assessments.controller.ts', 'const code = z', '@Controller('),
    );
  });

  it('MOB-FORM-01 service-case assessment bodies (case-assessments.controller.ts)', () => {
    expect(marked('assessment-service.ts', 'service-bodies')).toBe(
      serverSlice('modules/casework/internal/case-assessments.controller.ts', 'const Answers = FormAnswers', '@Controller('),
    );
  });

  it('MOB-SIG-01 e-signature bodies (esign.controller.ts)', () => {
    expect(marked('esign.ts', 'esign-bodies')).toBe(
      serverSlice('modules/esign/internal/esign.controller.ts', 'const code = z', 'const VoidBody'),
    );
  });

  it('MOB-APPR-02 approval decision body (work.controller.ts)', () => {
    expect(marked('approval.ts', 'decide-body')).toBe(
      serverSlice('modules/workflow/internal/work.controller.ts', 'const DecideBody = z', 'const MINOR_WORDS'),
    );
  });
});
