import type { RichBlock, RichNote, RichSpan } from './contact-note';

/**
 * Increment 150: the editor's content to and from the stored rich note. Only the structure the
 * note allows is kept (paragraphs, headings, lists; bold, italic, underline, strike; alignment);
 * anything else becomes plain text, and a note is rendered with DOM nodes, never innerHTML.
 */
const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
type Marks = Omit<RichSpan, 'text'>;

function align(el: HTMLElement): RichBlock['align'] {
  const a = (el.style?.textAlign || el.getAttribute('align') || '').toLowerCase();
  return a === 'center' || a === 'right' || a === 'justify' ? a : undefined;
}

function marksOf(el: HTMLElement, outer: Marks): Marks {
  const m = { ...outer };
  const tag = el.tagName;
  if (
    tag === 'B' ||
    tag === 'STRONG' ||
    Number(el.style?.fontWeight) >= 600 ||
    el.style?.fontWeight === 'bold'
  )
    m.b = true;
  if (tag === 'I' || tag === 'EM' || el.style?.fontStyle === 'italic') m.i = true;
  if (tag === 'U' || el.style?.textDecorationLine?.includes('underline')) m.u = true;
  if (
    tag === 'S' ||
    tag === 'STRIKE' ||
    tag === 'DEL' ||
    el.style?.textDecorationLine?.includes('line-through')
  )
    m.s = true;
  return m;
}

/** Inline content of a node as lines (a <br> starts a new line). */
function inline(node: Node, marks: Marks, lines: RichSpan[][]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    if (text) (lines[lines.length - 1] as RichSpan[]).push({ text, ...marks });
    return;
  }
  if (!(node instanceof HTMLElement)) return;
  if (node.tagName === 'BR') {
    lines.push([]);
    return;
  }
  const m = marksOf(node, marks);
  node.childNodes.forEach((c) => inline(c, m, lines));
}

function tidy(line: RichSpan[]): RichSpan[] {
  const out: RichSpan[] = [];
  for (const s of line) {
    const span: RichSpan = { text: s.text };
    if (s.b) span.b = true;
    if (s.i) span.i = true;
    if (s.u) span.u = true;
    if (s.s) span.s = true;
    const last = out[out.length - 1];
    if (
      last &&
      !!last.b === !!span.b &&
      !!last.i === !!span.i &&
      !!last.u === !!span.u &&
      !!last.s === !!span.s
    )
      last.text += span.text;
    else out.push(span);
  }
  return out;
}

const hasText = (line: RichSpan[]) => line.some((s) => s.text.trim());

/** The editor's DOM as a rich note (empty blocks dropped); null when nothing is written. */
export function domToNote(root: HTMLElement): RichNote | null {
  const blocks: RichBlock[] = [];
  let loose: RichSpan[][] = [[]];
  const flushLoose = () => {
    for (const l of loose) if (hasText(l)) blocks.push({ type: 'p', lines: [tidy(l)] });
    loose = [[]];
  };
  const visit = (el: HTMLElement) => {
    const tag = el.tagName;
    if (tag === 'UL' || tag === 'OL') {
      const lines: RichSpan[][] = [];
      el.querySelectorAll(':scope > li').forEach((li) => {
        const parts: RichSpan[][] = [[]];
        inline(li, {}, parts);
        const line = tidy(parts.flatMap((p, i) => (i ? [{ text: ' ' }, ...p] : p)));
        if (hasText(line)) lines.push(line);
      });
      if (lines.length) blocks.push({ type: tag === 'UL' ? 'ul' : 'ol', lines, ...withAlign(align(el)) });
      return;
    }
    if (Array.from(el.children).some((c) => BLOCK.has(c.tagName))) {
      el.childNodes.forEach((c) =>
        c instanceof HTMLElement && BLOCK.has(c.tagName) ? visit(c) : inline(c, {}, loose),
      );
      flushLoose();
      return;
    }
    const lines: RichSpan[][] = [[]];
    inline(el, {}, lines);
    const type = /^H[1-6]$/.test(tag) ? 'h' : 'p';
    for (const l of lines) if (hasText(l)) blocks.push({ type, lines: [tidy(l)], ...withAlign(align(el)) });
  };
  root.childNodes.forEach((n) => {
    if (n instanceof HTMLElement && BLOCK.has(n.tagName)) {
      flushLoose();
      visit(n);
    } else inline(n, {}, loose);
  });
  flushLoose();
  return blocks.length ? { blocks } : null;
}

const withAlign = (a: RichBlock['align']) => (a ? { align: a } : {});

function spanNode(doc: Document, s: RichSpan): Node {
  let node: Node = doc.createTextNode(s.text);
  for (const [flag, tag] of [
    ['s', 's'],
    ['u', 'u'],
    ['i', 'i'],
    ['b', 'b'],
  ] as const) {
    if (!s[flag]) continue;
    const el = doc.createElement(tag);
    el.appendChild(node);
    node = el;
  }
  return node;
}

/** Fills the editor with a stored note (DOM nodes, never HTML strings). */
export function noteToDom(root: HTMLElement, note: RichNote | null, fallback: string): void {
  const doc = root.ownerDocument;
  root.replaceChildren();
  const blocks: RichBlock[] =
    note?.blocks ?? fallback.split('\n').map((t) => ({ type: 'p' as const, lines: [[{ text: t }]] }));
  for (const b of blocks) {
    const el = doc.createElement(b.type === 'h' ? 'h3' : b.type === 'p' ? 'p' : b.type);
    if (b.align) el.style.textAlign = b.align;
    if (b.type === 'ul' || b.type === 'ol')
      for (const line of b.lines) {
        const li = doc.createElement('li');
        line.forEach((s) => li.appendChild(spanNode(doc, s)));
        el.appendChild(li);
      }
    else {
      (b.lines[0] ?? []).forEach((s) => el.appendChild(spanNode(doc, s)));
      if (!el.childNodes.length) el.appendChild(doc.createElement('br'));
    }
    root.appendChild(el);
  }
}
