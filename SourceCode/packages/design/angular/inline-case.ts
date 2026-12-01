/**
 * UI refresh phase 2: puts a title into running text ("Search …", "Hide … at a glance") in lower case
 * while keeping acronyms as written, so "Title IV-E assistance" reads "title IV-E assistance" and
 * "CPS cases" stays "CPS cases" (a word with two or more capitals is treated as an acronym).
 */
export function inlineCase(title: string): string {
  return title
    .split(' ')
    .map((w) => (/[A-Z].*[A-Z]/.test(w) ? w : w.toLowerCase()))
    .join(' ');
}
