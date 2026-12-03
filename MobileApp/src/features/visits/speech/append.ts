/**
 * CPS-009 (client defects 2026-11): dictated text added to a plain text value, with a space between
 * it and what is already there. Copied from SourceCode/apps/web/src/app/shared/dictation.ts.
 */
export function appendDictated(current: string | null | undefined, text: string): string {
  const before = current ?? '';
  return before && !/\s$/.test(before) ? `${before} ${text}` : `${before}${text}`;
}
