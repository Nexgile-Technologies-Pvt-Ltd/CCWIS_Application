import { clampViewport, dragTo, fitBox, hitMark, IDENTITY, MAX_SCALE, panBy, toFraction, toScreen, zoomAround, zoomStep } from './viewport';

const box = { width: 200, height: 400 };

describe('outline zoom, pan and hit testing (functional spec §5.1; MOB-BODY-11)', () => {
  it('maps screen points to outline fractions and back at any zoom', () => {
    expect(toFraction(IDENTITY, box, 100, 200)).toEqual({ x: 0.5, y: 0.5 });
    expect(toFraction(IDENTITY, box, -1, 10)).toBeNull();
    const v = zoomAround(IDENTITY, 2, 100, 200, box);
    expect(v).toEqual({ scale: 2, tx: -100, ty: -200 });
    const f = toFraction(v, box, 30, 70)!;
    const p = toScreen(v, box, f.x, f.y);
    expect([p.x, p.y]).toEqual([30, 70]);
  });

  it('keeps the point under the fingers in place while pinching, and never shows space past the outline', () => {
    const v = zoomAround(IDENTITY, 3, 40, 80, box);
    const before = toFraction(IDENTITY, box, 40, 80)!;
    const after = toFraction(v, box, 40, 80)!;
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
    expect(zoomAround(IDENTITY, 50, 0, 0, box).scale).toBe(MAX_SCALE);
    expect(zoomAround(v, 0.2, 0, 0, box)).toEqual({ scale: 1, tx: 0, ty: 0 });
    expect(panBy(v, 10_000, -10_000, box)).toEqual({ scale: 3, tx: 0, ty: -800 });
    expect(clampViewport({ scale: 2, tx: 50, ty: -1000 }, box)).toEqual({ scale: 2, tx: 0, ty: -400 });
  });

  it('zoom buttons zoom about the middle', () => {
    const v = zoomStep(IDENTITY, 1, box);
    expect(v.scale).toBe(1.5);
    const mid = toFraction(v, box, 100, 200)!;
    expect(mid.x).toBeCloseTo(0.5, 10);
    expect(mid.y).toBeCloseTo(0.5, 10);
    expect(zoomStep(v, -1, box)).toEqual(IDENTITY);
  });

  it('finds the nearest mark within its 44 pt target, and drags marks without leaving the outline', () => {
    const marks = [
      { x: 0.5, y: 0.5 },
      { x: 0.55, y: 0.5 },
    ];
    expect(hitMark(IDENTITY, box, marks, 100, 200)).toBe(0);
    expect(hitMark(IDENTITY, box, marks, 109, 200)).toBe(1);
    expect(hitMark(IDENTITY, box, marks, 100, 223)).toBe(-1);
    const zoomed = zoomAround(IDENTITY, 4, 100, 200, box);
    // At 4× the marks are 40 points apart, so a touch between them picks the nearer one.
    expect(hitMark(zoomed, box, marks, 118, 200)).toBe(0);
    expect(hitMark(zoomed, box, marks, 122, 200)).toBe(1);
    expect(dragTo(zoomed, box, { x: 0.5, y: 0.5 }, 40, -80)).toEqual({ x: 0.55, y: 0.45 });
    expect(dragTo(IDENTITY, box, { x: 0.9, y: 0.1 }, 500, -500)).toEqual({ x: 1, y: 0 });
  });

  it('fits the outline in the space it has, keeping its shape', () => {
    expect(fitBox({ width: 200, height: 400 }, { width: 360, height: 300 })).toEqual({ width: 150, height: 300 });
    expect(fitBox({ width: 200, height: 240 }, { width: 300, height: 900 })).toEqual({ width: 300, height: 360 });
  });
});
