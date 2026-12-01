/**
 * Rich text as the CJAMS narrative editor formats it (increment 148): bold, italic, underline,
 * strike-through and two heading levels, in paragraphs and line breaks. Stored HTML is rebuilt from
 * an allow-list: every other tag is dropped, no tag keeps an attribute, and text is escaped, so a
 * page can show it as HTML. Plain text (for lists, read-aloud, print and search) is derived from it.
 */
const ALLOWED: Readonly<Record<string, string>> = {
  b: 'strong',
  strong: 'strong',
  i: 'em',
  em: 'em',
  u: 'u',
  s: 's',
  strike: 's',
  del: 's',
  h1: 'h1',
  h2: 'h2',
  p: 'p',
  div: 'p',
  br: 'br',
};
const BLOCKS = new Set(['p', 'h1', 'h2']);
/** Elements whose content is never text the worker typed. */
const DROP_CONTENT = new Set(['script', 'style', 'template', 'iframe', 'object', 'noscript', 'title']);
const NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    return NAMED[ref.toLowerCase()] ?? whole;
  });
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The allowed markup of `html`, or null when nothing but white space is left. */
export function sanitizeRichText(html: string | null | undefined): string | null {
  if (!html) return null;
  const out: string[] = [];
  const open: string[] = [];
  let skipping: string | null = null;
  // Comments first, then tags and text in order.
  const source = html.replace(/<!--[\s\S]*?(-->|$)/g, '');
  const token = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>|<|[^<]+/g;
  for (const m of source.matchAll(token)) {
    const [whole, slash, rawName] = m;
    if (rawName === undefined) {
      if (!skipping) out.push(escape(decodeEntities(whole)));
      continue;
    }
    const name = rawName.toLowerCase();
    if (DROP_CONTENT.has(name)) {
      skipping = slash ? null : name;
      continue;
    }
    if (skipping) continue;
    const tag = ALLOWED[name];
    if (!tag) continue;
    if (tag === 'br') {
      out.push('<br>');
      continue;
    }
    if (!slash) {
      // A block inside a block closes the open one (a paragraph cannot hold a heading).
      if (BLOCKS.has(tag)) closeTo(out, open, (t) => BLOCKS.has(t));
      out.push(`<${tag}>`);
      open.push(tag);
    } else if (open.includes(tag)) closeTo(out, open, (t) => t === tag);
  }
  while (open.length) out.push(`</${open.pop()}>`);
  const result = out.join('');
  return richTextToPlain(result) ? result : null;
}

function closeTo(out: string[], open: string[], until: (tag: string) => boolean): void {
  if (!open.some(until)) return;
  for (;;) {
    const t = open.pop() as string;
    out.push(`</${t}>`);
    if (until(t)) return;
  }
}

/** The text of sanitised rich text: one line per paragraph, heading or line break. */
export function richTextToPlain(html: string | null | undefined): string {
  if (!html) return '';
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h1|h2)>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Plain text as rich text (a narrative saved before increment 148): escaped, line breaks kept. */
export function plainToRichText(text: string | null | undefined): string | null {
  const t = text?.trim();
  return t ? escape(t).replace(/\r?\n/g, '<br>') : null;
}
