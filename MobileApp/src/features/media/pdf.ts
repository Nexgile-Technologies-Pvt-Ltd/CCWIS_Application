import type { ImageTool, EncodedImage } from './image';
import { MAX_UPLOAD_BYTES } from './rules';

/**
 * Scanned paper as PDF (MOB-ATT-05, BA305). The system document scanner (expo-camera
 * scanDocumentAsync: VisionKit on iOS, ML Kit on Android) finds the edges and returns page images and
 * a PDF. When its PDF is over CCWIS's 25 MB limit (MOB-ATT-03), the device rebuilds the PDF from the
 * page images at lower JPEG quality: one page per image, nothing else.
 */

export interface JpegInfo {
  width: number;
  height: number;
  components: 1 | 3 | 4;
}

/** Reads a JPEG's size and colour components from its start-of-frame marker. */
export function jpegInfo(bytes: Uint8Array): JpegInfo {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('NOT_A_JPEG');
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      const components = bytes[i + 9]!;
      if (components !== 1 && components !== 3 && components !== 4) throw new Error('UNSUPPORTED_JPEG');
      return { width, height, components };
    }
    i += 2 + len;
  }
  throw new Error('NOT_A_JPEG');
}

/** US Letter width in points; each page keeps its image's proportions. */
export const PAGE_WIDTH_PT = 612;

/** A PDF with one page per JPEG (DCTDecode, so the JPEG bytes go in unchanged). */
export function jpegsToPdf(pages: readonly Uint8Array[]): Uint8Array {
  if (!pages.length) throw new Error('NO_PAGES');
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (c: Uint8Array | string) => {
    const b = typeof c === 'string' ? enc.encode(c) : c;
    chunks.push(b);
    length += b.byteLength;
  };
  const object = (n: number, body: () => void) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  push('%PDF-1.4\n');
  // A comment of high bytes marks the file as binary (PDF 1.4 §3.4.1).
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const n = pages.length;
  // Objects: 1 catalog, 2 pages, then per page: page, contents, image.
  const pageObj = (i: number) => 3 + i * 3;
  object(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () => push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>`));
  pages.forEach((jpeg, i) => {
    const info = jpegInfo(jpeg);
    const w = PAGE_WIDTH_PT;
    const h = Math.round((PAGE_WIDTH_PT * info.height) / info.width);
    const space = info.components === 1 ? '/DeviceGray' : info.components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(pageObj(i), () =>
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageObj(i) + 2} 0 R >> >> /Contents ${pageObj(i) + 1} 0 R >>`),
    );
    object(pageObj(i) + 1, () => {
      push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    });
    object(pageObj(i) + 2, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode${info.components === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''} /Length ${jpeg.byteLength} >>\nstream\n`,
      );
      push(jpeg);
      push('\nendstream');
    });
  });
  const size = 3 + n * 3;
  const xref = length;
  push(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (let k = 1; k < size; k++) push(`${String(offsets[k]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

export interface PreparedScan {
  bytes: Uint8Array;
  pageCount: number;
  preview: EncodedImage;
  /** True when the device rebuilt the PDF to fit the limit. */
  rebuilt: boolean;
}

/** Page JPEG quality steps for a rebuilt PDF, largest first. */
export const SCAN_STEPS: readonly { quality: number; maxSide: number }[] = [
  { quality: 0.7, maxSide: 2200 },
  { quality: 0.55, maxSide: 1800 },
  { quality: 0.4, maxSide: 1500 },
];

export class ScanTooLargeError extends Error {
  constructor() {
    super('SCAN_TOO_LARGE');
  }
}

/** The scanner's PDF when it fits the limit, otherwise a PDF rebuilt from the pages. */
export async function prepareScan(
  tool: ImageTool,
  scan: { pdf: Uint8Array | null; pages: readonly string[] },
  limit = MAX_UPLOAD_BYTES,
): Promise<PreparedScan> {
  if (!scan.pages.length) throw new Error('NO_PAGES');
  const preview = await tool.jpeg(scan.pages[0]!, { quality: 0.5, maxSide: 480 });
  if (scan.pdf && scan.pdf.byteLength > 0 && scan.pdf.byteLength <= limit) return { bytes: scan.pdf, pageCount: scan.pages.length, preview, rebuilt: false };
  for (const step of SCAN_STEPS) {
    const jpegs: Uint8Array[] = [];
    for (const uri of scan.pages) jpegs.push((await tool.jpeg(uri, step)).bytes);
    const pdf = jpegsToPdf(jpegs);
    if (pdf.byteLength <= limit) return { bytes: pdf, pageCount: scan.pages.length, preview, rebuilt: true };
  }
  throw new ScanTooLargeError();
}
