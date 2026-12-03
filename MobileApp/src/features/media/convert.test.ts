import { ImageTooLargeError, PREVIEW, preparePhoto, type ImageTool } from './image';
import { ScanTooLargeError, jpegInfo, jpegsToPdf, prepareScan } from './pdf';

/** A minimal baseline JPEG: SOI, APP0, SOF0 (size and components), padding, EOI. Enough for the PDF writer. */
export function fakeJpeg(width: number, height: number, components: 1 | 3 = 3, padding = 0): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sofLen = 8 + components * 3;
  const sof = [0xff, 0xc0, sofLen >> 8, sofLen & 255, 8, height >> 8, height & 255, width >> 8, width & 255, components];
  for (let c = 0; c < components; c++) sof.push(c + 1, 0x11, 0);
  const head = [0xff, 0xd8, ...app0, ...sof];
  const out = new Uint8Array(head.length + padding + 2);
  out.set(head);
  out.set([0xff, 0xd9], head.length + padding);
  return out;
}

/** An image tool whose output size follows quality and scale, like a real encoder. */
function fakeTool(sourceBytes: number, side = 4000): ImageTool & { calls: { quality: number; maxSide?: number }[] } {
  const calls: { quality: number; maxSide?: number }[] = [];
  return {
    calls,
    async jpeg(_uri, opts) {
      calls.push(opts);
      const s = Math.min(side, opts.maxSide ?? side);
      const scale = (s / side) ** 2;
      // Capped just above the limit: a larger output only needs to be too large.
      const size = Math.min(26 * 1024 * 1024 + 1, Math.max(64, Math.round(sourceBytes * opts.quality * scale)));
      return { bytes: fakeJpeg(s, Math.round(s * 0.75), 3, size), width: s, height: Math.round(s * 0.75) };
    },
  };
}

describe('MOB-ATT-03 photos to an accepted type within the size limit', () => {
  it('keeps a JPEG within the limit untouched and makes a compressed preview (MOB-ATT-08)', async () => {
    const tool = fakeTool(4_000_000);
    const bytes = new Uint8Array(4_000_000);
    const out = await preparePhoto(tool, { uri: 'file:///cache/a.jpg', contentType: 'image/jpeg', bytes, width: 4000, height: 3000 });
    expect(out.bytes).toBe(bytes);
    expect(out.contentType).toBe('image/jpeg');
    expect(out.convertedFrom).toBeNull();
    expect(tool.calls).toEqual([{ quality: PREVIEW.quality, maxSide: PREVIEW.maxSide }]);
    expect(out.preview.width).toBe(PREVIEW.maxSide);
  });

  it('converts HEIC to JPEG and records the original type', async () => {
    const tool = fakeTool(3_000_000);
    const out = await preparePhoto(tool, { uri: 'file:///cache/a.heic', contentType: 'image/heic', bytes: new Uint8Array(3_000_000) });
    expect(out.contentType).toBe('image/jpeg');
    expect(out.convertedFrom).toBe('image/heic');
    expect(out.width).toBe(4000);
  });

  it('re-encodes until a large photo fits 25 MB', async () => {
    const tool = fakeTool(60_000_000);
    const out = await preparePhoto(tool, { uri: 'u', contentType: 'image/jpeg', bytes: new Uint8Array(30_000_000) }, 25 * 1024 * 1024);
    expect(out.bytes.byteLength).toBeLessThanOrEqual(25 * 1024 * 1024);
    expect(out.convertedFrom).toBeNull();
    expect(tool.calls.length).toBeGreaterThan(2);
  });

  it('refuses a photo that cannot be made small enough', async () => {
    await expect(preparePhoto(fakeTool(10_000_000_000), { uri: 'u', contentType: 'image/heic', bytes: new Uint8Array(10) })).rejects.toBeInstanceOf(
      ImageTooLargeError,
    );
  });
});

describe('MOB-ATT-05 scanned paper to PDF', () => {
  it('reads JPEG size and colour components', () => {
    expect(jpegInfo(fakeJpeg(1700, 2200))).toEqual({ width: 1700, height: 2200, components: 3 });
    expect(jpegInfo(fakeJpeg(800, 600, 1))).toEqual({ width: 800, height: 600, components: 1 });
    expect(() => jpegInfo(new Uint8Array([1, 2, 3]))).toThrow('NOT_A_JPEG');
  });

  it('writes a valid PDF with one page per image and a correct cross-reference table', () => {
    const pages = [fakeJpeg(1700, 2200), fakeJpeg(800, 600, 1)];
    const pdf = jpegsToPdf(pages);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('/ColorSpace /DeviceGray');
    expect(text).toContain('/MediaBox [0 0 612 792]');
    // Every xref entry points at "n 0 obj".
    const xrefAt = Number(text.match(/startxref\n(\d+)/)![1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const entries = text.slice(xrefAt).split('\n').slice(3).filter((l) => / n $/.test(l));
    entries.forEach((line, i) => {
      const off = Number(line.slice(0, 10));
      expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    expect(entries).toHaveLength(1 + 1 + pages.length * 3);
  });

  it('uses the scanner’s PDF when it fits, and rebuilds it from the pages when it does not', async () => {
    const tool = fakeTool(5_000_000, 2200);
    const small = await prepareScan(tool, { pdf: new Uint8Array(1000), pages: ['p1', 'p2'] });
    expect(small).toMatchObject({ rebuilt: false, pageCount: 2 });
    const rebuilt = await prepareScan(tool, { pdf: new Uint8Array(30 * 1024 * 1024), pages: ['p1', 'p2'] });
    expect(rebuilt.rebuilt).toBe(true);
    expect(rebuilt.bytes.byteLength).toBeLessThanOrEqual(25 * 1024 * 1024);
    expect(new TextDecoder('latin1').decode(rebuilt.bytes.slice(0, 8))).toBe('%PDF-1.4');
    await expect(prepareScan(fakeTool(200_000_000, 2200), { pdf: null, pages: ['p1', 'p2', 'p3'] })).rejects.toBeInstanceOf(ScanTooLargeError);
  });
});
