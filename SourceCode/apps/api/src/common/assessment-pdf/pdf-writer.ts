import { type PDFFont, type PDFImage, type PDFPage, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/**
 * Increment 223 (A-5): a small flowing-layout writer over pdf-lib — headings, label and value pairs,
 * wrapped paragraphs, tables that repeat their header on a new page, images, and a footer stamped on
 * every page at the end. US Letter, the standard Helvetica fonts (no font files; WinAnsi text only:
 * other characters are replaced, see `printable`). Black text on white: a print document.
 */
const PAGE = { width: 612, height: 792, margin: 54, footer: 40 } as const;
const SIZE = { body: 10, small: 8, h1: 16, h2: 13, h3: 11 } as const;
const LEADING = 1.3;
const INK = rgb(0, 0, 0);
const MUTED = rgb(0.25, 0.25, 0.25);
const RULE = rgb(0.55, 0.55, 0.55);

/** Common characters outside WinAnsi, as their nearest printable text. */
const REPLACE: Readonly<Record<string, string>> = {
  '≥': '>=',
  '≤': '<=',
  '≠': '!=',
  '→': '->',
  '←': '<-',
  '✓': 'Yes',
  '✔': 'Yes',
  ' ': ' ',
  '\t': '  ',
};

export interface FooterText {
  readonly generated: string;
  readonly confidentiality: string;
}

export class PdfWriter {
  private page!: PDFPage;
  private y = 0;

  private constructor(
    private readonly doc: PDFDocument,
    private readonly font: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.newPage();
  }

  static async create(title: string): Promise<PdfWriter> {
    const doc = await PDFDocument.create();
    doc.setTitle(title);
    doc.setCreator('CCWIS');
    doc.setProducer('CCWIS');
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    return new PdfWriter(doc, font, bold);
  }

  private get width(): number {
    return PAGE.width - 2 * PAGE.margin;
  }

  private newPage(): void {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - PAGE.margin;
  }

  /** Starts a new page unless `height` points still fit above the footer. */
  private ensure(height: number): void {
    if (this.y - height < PAGE.margin + PAGE.footer) this.newPage();
  }

  /** The text with every character the font cannot encode replaced (WinAnsi). */
  printable(text: string, font: PDFFont = this.font): string {
    const known = new Set(font.getCharacterSet());
    let out = '';
    for (const ch of text.replace(/\r\n?/g, '\n')) {
      if (ch === '\n' || known.has(ch.codePointAt(0) ?? 0)) out += ch;
      else out += REPLACE[ch] ?? '?';
    }
    return out;
  }

  /** The text broken into lines no wider than `width` (long words are split). */
  wrap(text: string, width: number, size: number, font: PDFFont = this.font): string[] {
    const lines: string[] = [];
    for (const para of this.printable(text, font).split('\n')) {
      let line = '';
      for (const word of para.split(/ +/)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) {
          line = next;
          continue;
        }
        if (line) lines.push(line);
        line = word;
        while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      lines.push(line);
    }
    return lines;
  }

  private lines(lines: readonly string[], x: number, size: number, font: PDFFont, color = INK): void {
    for (const line of lines) {
      this.ensure(size * LEADING);
      this.y -= size * LEADING;
      if (line) this.page.drawText(line, { x, y: this.y + size * 0.25, size, font, color });
    }
  }

  heading(text: string, level: 1 | 2 | 3): void {
    const size = level === 1 ? SIZE.h1 : level === 2 ? SIZE.h2 : SIZE.h3;
    const lines = this.wrap(text, this.width, size, this.bold);
    this.ensure(size * LEADING * Math.min(lines.length, 2) + size * 2.5); // keep with what follows
    this.y -= level === 1 ? 0 : size * 0.6;
    this.lines(lines, PAGE.margin, size, this.bold);
    if (level === 2) {
      this.page.drawLine({
        start: { x: PAGE.margin, y: this.y - 2 },
        end: { x: PAGE.margin + this.width, y: this.y - 2 },
        thickness: 0.5,
        color: RULE,
      });
      this.y -= 4;
    }
  }

  /** "Label: value", the value wrapped beside a label column (stacked when the label is long). */
  pair(label: string, value: string, indent = 0): void {
    const x = PAGE.margin + indent;
    const labelWidth = Math.min(200, (this.width - indent) * 0.4);
    const labels = this.wrap(label, labelWidth - 8, SIZE.body, this.bold);
    const values = this.wrap(value || '—', this.width - indent - labelWidth, SIZE.body);
    const rows = Math.max(labels.length, values.length);
    const line = SIZE.body * LEADING;
    if (rows <= 6) this.ensure(rows * line);
    for (let n = 0; n < rows; n++) {
      this.ensure(line);
      this.y -= line;
      const y = this.y + SIZE.body * 0.25;
      const l = labels[n];
      const v = values[n];
      if (l) this.page.drawText(l, { x, y, size: SIZE.body, font: this.bold, color: INK });
      if (v) this.page.drawText(v, { x: x + labelWidth, y, size: SIZE.body, font: this.font, color: INK });
    }
    this.y -= 3;
  }

  text(text: string, options: { indent?: number; muted?: boolean; bold?: boolean } = {}): void {
    const indent = options.indent ?? 0;
    const font = options.bold ? this.bold : this.font;
    const lines = this.wrap(text, this.width - indent, SIZE.body, font);
    this.lines(lines, PAGE.margin + indent, SIZE.body, font, options.muted ? MUTED : INK);
    this.y -= 3;
  }

  /** A table with its header repeated on each new page; column widths by content, wrapped cells. */
  table(columns: readonly string[], rows: readonly (readonly string[])[], indent = 0): void {
    if (!columns.length) return;
    const widths = this.columnWidths(columns, rows, this.width - indent);
    const header = () => this.row(columns, widths, indent, true);
    this.ensure(SIZE.small * LEADING * 4);
    header();
    for (const cells of rows) {
      const height = this.rowHeight(cells, widths, false);
      if (this.y - height < PAGE.margin + PAGE.footer) {
        this.newPage();
        header();
      }
      this.row(cells, widths, indent, false);
    }
    this.y -= 6;
  }

  private columnWidths(columns: readonly string[], rows: readonly (readonly string[])[], total: number) {
    const want = columns.map((c, i) =>
      Math.max(
        this.bold.widthOfTextAtSize(this.printable(c, this.bold), SIZE.small),
        ...rows.map((r) => this.font.widthOfTextAtSize(this.printable(r[i] ?? ''), SIZE.small)),
      ),
    );
    const floor = Math.min(60, total / columns.length);
    const capped = want.map((w) => Math.max(floor, Math.min(w + 8, total * 0.6)));
    const sum = capped.reduce((a, b) => a + b, 0);
    return capped.map((w) => (w / sum) * total);
  }

  private rowHeight(cells: readonly string[], widths: readonly number[], head: boolean): number {
    const font = head ? this.bold : this.font;
    const lines = widths.map((w, i) => this.wrap(cells[i] ?? '', w - 6, SIZE.small, font).length);
    return Math.max(1, ...lines) * SIZE.small * LEADING + 4;
  }

  private row(cells: readonly string[], widths: readonly number[], indent: number, head: boolean): void {
    const font = head ? this.bold : this.font;
    const height = this.rowHeight(cells, widths, head);
    let x = PAGE.margin + indent;
    const top = this.y;
    widths.forEach((w, i) => {
      this.page.drawRectangle({ x, y: top - height, width: w, height, borderColor: RULE, borderWidth: 0.5 });
      const lines = this.wrap(cells[i] ?? '', w - 6, SIZE.small, font);
      lines.forEach((line, n) => {
        const y = top - 2 - (n + 1) * SIZE.small * LEADING + SIZE.small * 0.3;
        if (line) this.page.drawText(line, { x: x + 3, y, size: SIZE.small, font, color: INK });
      });
      x += w;
    });
    this.y = top - height;
  }

  /** An embedded PNG or JPEG data URL (a drawn signature), with a caption; null when it is not one. */
  async image(dataUrl: string, caption: string, indent = 0): Promise<boolean> {
    const embedded = await this.embed(dataUrl);
    if (!embedded) return false;
    const scale = Math.min(1, 220 / embedded.width, 70 / embedded.height);
    const width = Math.max(1, embedded.width * scale);
    const height = Math.max(1, embedded.height * scale);
    this.ensure(height + SIZE.body * LEADING * 2);
    this.y -= height + 2;
    this.page.drawRectangle({
      x: PAGE.margin + indent,
      y: this.y,
      width: Math.max(width, 120),
      height,
      borderColor: RULE,
      borderWidth: 0.5,
    });
    this.page.drawImage(embedded, { x: PAGE.margin + indent, y: this.y, width, height });
    this.text(caption, { indent, muted: true });
    return true;
  }

  private async embed(dataUrl: string): Promise<PDFImage | null> {
    const match = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
    if (!match) return null;
    try {
      const bytes = Buffer.from(match[2] ?? '', 'base64');
      return match[1] === 'png' ? await this.doc.embedPng(bytes) : await this.doc.embedJpg(bytes);
    } catch {
      return null;
    }
  }

  space(points = 6): void {
    this.y -= points;
  }

  /** Stamps the footer on every page and returns the file. */
  async finish(footer: FooterText): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((page, i) => {
      const y = PAGE.margin - 14;
      const confidential = this.wrap(footer.confidentiality, this.width, SIZE.small)[0] ?? '';
      page.drawText(confidential, { x: PAGE.margin, y: y + 12, size: SIZE.small, font: this.bold });
      page.drawText(this.printable(`Generated ${footer.generated}`), {
        x: PAGE.margin,
        y,
        size: SIZE.small,
        font: this.font,
        color: MUTED,
      });
      const label = `Page ${i + 1} of ${pages.length}`;
      const w = this.font.widthOfTextAtSize(label, SIZE.small);
      page.drawText(label, { x: PAGE.margin + this.width - w, y, size: SIZE.small, font: this.font });
    });
    return this.doc.save();
  }
}
