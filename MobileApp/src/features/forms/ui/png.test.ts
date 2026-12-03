import { inflateSync } from 'node:zlib';
import { MAX_DRAWN } from '../signatures/service';
import { base64, encodePng, rasterise, signaturePng, PNG_SIZE } from './png';

describe('drawn signatures as PNG data URLs (MOB-SIG-01; esign.service.ts drawn image rules)', () => {
  it('encodes base64 like the platform does', () => {
    for (const s of ['', 'a', 'ab', 'abc', 'abcd', 'signature']) expect(base64(Buffer.from(s))).toBe(Buffer.from(s).toString('base64'));
  });

  it('writes a valid PNG whose pixels are the strokes', () => {
    const bits = rasterise([[{ x: 0, y: 50 }, { x: 300, y: 50 }]], { width: 300, height: 100 });
    const png = Buffer.from(encodePng(bits, PNG_SIZE.width, PNG_SIZE.height));
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(600);
    expect(png.readUInt32BE(20)).toBe(200);
    const idatLen = png.readUInt32BE(33);
    expect(png.subarray(37, 41).toString('latin1')).toBe('IDAT');
    const raw = inflateSync(png.subarray(41, 41 + idatLen));
    const rowBytes = 75;
    expect(raw.length).toBe((rowBytes + 1) * 200);
    // The middle row is drawn (black bits), the top row is blank (all white).
    const row = (y: number) => raw.subarray(y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1));
    expect(row(100).some((b) => b !== 0xff)).toBe(true);
    expect(row(0).every((b) => b === 0xff)).toBe(true);
  });

  it('gives a data URL CCWIS accepts, or nothing when nothing was drawn', () => {
    const url = signaturePng([[{ x: 10, y: 10 }, { x: 120, y: 60 }, { x: 200, y: 20 }]], { width: 320, height: 160 })!;
    expect(url).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
    expect(url.length).toBeLessThan(MAX_DRAWN);
    expect(signaturePng([], { width: 320, height: 160 })).toBeNull();
    expect(signaturePng([[]], { width: 320, height: 160 })).toBeNull();
  });
});
