import { checkAnnotation } from '../annotations';
import { dragToShape, fitBox, shapeToSvg } from './draw';

describe('photo marks geometry', () => {
  const box = { width: 400, height: 300 };
  const style = { colour: '#d83933' as const, width: 0.01 };

  it('turns drags into valid shapes in photo fractions', () => {
    const pen = dragToShape('pen', [{ x: 0, y: 0 }, { x: 40, y: 30 }, { x: 80, y: 60 }], box, style);
    const arrow = dragToShape('arrow', [{ x: 40, y: 30 }, { x: 200, y: 150 }], box, style);
    const ellipse = dragToShape('ellipse', [{ x: 100, y: 75 }, { x: 300, y: 225 }], box, style);
    expect(pen).toMatchObject({ kind: 'path', points: [[0, 0], [0.1, 0.1], [0.2, 0.2]] });
    expect(arrow).toEqual({ kind: 'arrow', from: [0.1, 0.1], to: [0.5, 0.5], ...style });
    expect(ellipse).toEqual({ kind: 'ellipse', center: [0.5, 0.5], rx: 0.25, ry: 0.25, ...style });
    expect(checkAnnotation({ shapes: [pen, arrow, ellipse], label: null, comment: null }).ok).toBe(true);
  });

  it('ignores taps and clamps drags that leave the photo', () => {
    expect(dragToShape('arrow', [{ x: 10, y: 10 }, { x: 12, y: 11 }], box, style)).toBeNull();
    expect(dragToShape('ellipse', [{ x: 10, y: 10 }, { x: 200, y: 11 }], box, style)).toBeNull();
    expect(dragToShape('arrow', [{ x: 200, y: 150 }, { x: 900, y: -50 }], box, style)).toMatchObject({ to: [1, 0] });
    expect(dragToShape('pen', [{ x: 1, y: 1 }], box, style)).toBeNull();
  });

  it('draws shapes at any display size', () => {
    expect(shapeToSvg({ kind: 'path', points: [[0, 0], [0.5, 0.5]], ...style }, box)).toEqual({ d: 'M0 0 L200 150', strokeWidth: 4, colour: '#d83933' });
    const arrow = shapeToSvg({ kind: 'arrow', from: [0, 0.5], to: [1, 0.5], ...style }, box);
    expect(arrow.d.startsWith('M0 150 L400 150 M')).toBe(true);
    const ell = shapeToSvg({ kind: 'ellipse', center: [0.5, 0.5], rx: 0.25, ry: 0.1, ...style }, { width: 800, height: 600 });
    expect(ell.d).toBe('M200 300 A200 60 0 1 0 600 300 A200 60 0 1 0 200 300 Z');
    expect(ell.strokeWidth).toBe(8);
  });

  it('fits a photo inside a frame keeping its shape', () => {
    expect(fitBox({ width: 4000, height: 3000 }, { width: 400, height: 600 })).toEqual({ width: 400, height: 300 });
    expect(fitBox({ width: 3000, height: 4000 }, { width: 400, height: 400 })).toEqual({ width: 300, height: 400 });
    expect(fitBox({ width: null, height: null }, { width: 400, height: 400 })).toEqual({ width: 400, height: 300 });
  });
});
