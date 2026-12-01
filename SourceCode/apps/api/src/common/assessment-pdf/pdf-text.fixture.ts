import { decodePDFRawStream, PDFDocument, PDFRawStream } from 'pdf-lib';

/**
 * Increment 223 (tests only): the text drawn in a PDF that pdf-lib wrote — every content stream
 * inflated with pdf-lib's own decoder, then each `<hex> Tj` string read as WinAnsi (Latin-1 for the
 * characters tests use). One line per drawn string; `pages` is the page count.
 */
export async function pdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const doc = await PDFDocument.load(bytes);
  const lines: string[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    let content: string;
    try {
      content = Buffer.from(decodePDFRawStream(object).decode()).toString('latin1');
    } catch {
      continue;
    }
    for (const m of content.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g))
      lines.push(Buffer.from(m[1] ?? '', 'hex').toString('latin1'));
  }
  return { text: lines.join('\n'), pages: doc.getPageCount() };
}
