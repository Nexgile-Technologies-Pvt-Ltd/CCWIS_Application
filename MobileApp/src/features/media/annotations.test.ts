import { FileAnnotateBody, checkAnnotation, strokeToPath, type Shape } from './annotations';

const arrow: Shape = { kind: 'arrow', from: [0.1, 0.1], to: [0.5, 0.5], colour: '#d83933', width: 0.01 };

describe('MOB-ATT-07 photo annotation', () => {
  it('accepts marks, a label and a comment, and stores blanks as null', () => {
    const r = checkAnnotation({ shapes: [arrow], label: '  Bruise, left arm ', comment: '' });
    expect(r).toEqual({ ok: true, value: { shapes: [arrow], label: 'Bruise, left arm', comment: null } });
  });

  it('refuses marks outside the photo, too-long text and an empty annotation', () => {
    const outside = checkAnnotation({ shapes: [{ ...arrow, to: [1.2, 0.5] }], label: null, comment: null });
    expect(outside).toMatchObject({ ok: false, problems: [{ field: 'shapes', code: 'INVALID' }] });
    const long = checkAnnotation({ shapes: [], label: 'x'.repeat(201), comment: 'y'.repeat(2001) });
    expect(long.ok ? [] : long.problems.map((p) => p.field)).toEqual(['label', 'comment']);
    expect(checkAnnotation({ shapes: [], label: ' ', comment: null })).toMatchObject({ ok: false, problems: [{ code: 'REQUIRED' }] });
    expect(checkAnnotation({ shapes: [{ ...arrow, colour: '#00ff00' }], label: null, comment: null }).ok).toBe(false);
  });

  it('turns a drawn stroke into a compact path in photo fractions', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 100, y: 50 },
      { x: 250, y: 500 },
      { x: 999, y: 999 },
    ];
    const p = strokeToPath(pts, { width: 500, height: 500 }, { colour: '#ffbe2e', width: 0.008 });
    expect(p).toEqual({ kind: 'path', points: [[0, 0], [0.2, 0.1], [0.5, 1], [1, 1]], colour: '#ffbe2e', width: 0.008 });
    expect(strokeToPath([{ x: 1, y: 1 }], { width: 10, height: 10 }, { colour: '#ffffff', width: 0.01 })).toBeNull();
  });

  it('builds the file.annotate payload of the API contract', () => {
    const body = FileAnnotateBody.parse({ documentId: '019a3025-0000-7000-8000-000000000001', shapes: [arrow], label: null, comment: 'See arrow' });
    expect(Object.keys(body).sort()).toEqual(['comment', 'documentId', 'label', 'shapes']);
  });
});
