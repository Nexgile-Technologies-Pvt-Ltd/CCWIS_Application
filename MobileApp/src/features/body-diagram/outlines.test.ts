import { defaultReferenceData } from '../../../test/stand-in-ccwis/src/codes';
import { pointInPolygon } from './geometry';
import { BODY_VIEWS } from './model';
import { AGE_BANDS, OUTLINES, ageBandFor, ageInYears, anchorOf, currentOutline, getOutline, regionAt, regionsOf, viewsFor } from './outlines';

const injuryAreas = defaultReferenceData().find((t) => t.key === 'injury-area')!.values.map((v) => v.key);

describe('outline catalogue', () => {
  it('MOB-BODY-01 offers front and back, left and right sides and head-and-face detail, front first', () => {
    expect(viewsFor('all')).toEqual(['front', 'back', 'left', 'right', 'head']);
    for (const view of BODY_VIEWS) expect(currentOutline('all', view).view).toBe(view);
  });

  it('MOB-BODY-03 gives every outline a unique id and version, found again by both', () => {
    const keys = OUTLINES.map((o) => `${o.id}@${o.version}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const o of OUTLINES) expect(getOutline({ id: o.id, version: o.version })).toBe(o);
    expect(getOutline({ id: 'child-all-front', version: 99 })).toBeNull();
  });

  it('MOB-BODY-04 maps outline regions only to CCWIS injury-area codes', () => {
    for (const o of OUTLINES) for (const r of regionsOf(o)) expect(injuryAreas).toContain(r);
    // The twelve areas of tech §11.1 all appear on some outline.
    const mapped = new Set(OUTLINES.flatMap(regionsOf));
    for (const r of ['head', 'face', 'neck', 'chest', 'back', 'abdomen', 'buttocks', 'genital-area', 'arms', 'hands', 'legs', 'feet'])
      expect(mapped).toContain(r);
  });

  it('MOB-BODY-02 shows the genital area as a labelled zone with no anatomical drawing', () => {
    const front = currentOutline('all', 'front');
    expect(regionsOf(front)).toContain('genital-area');
    expect(front.shapes.filter((s) => s.kind === 'zone')).toHaveLength(1);
    expect(front.labels.map((l) => l.text).join(' ')).toBe('R L Genital area');
    // The genital area is never drawn on any other outline, and there is no guide drawing near it.
    for (const o of OUTLINES.filter((x) => x.view !== 'front')) expect(o.shapes.some((s) => s.kind === 'zone')).toBe(false);
    expect(front.shapes.filter((s) => s.kind === 'guide')).toHaveLength(0);
  });

  it('MOB-BODY-02 uses one band for every child until Decision D12 sets the age bands', () => {
    expect(AGE_BANDS.map((b) => b.key)).toEqual(['all']);
    expect(ageBandFor('2020-11-02', Date.parse('2026-12-03T12:00:00Z')).key).toBe('all');
    expect(ageBandFor(null, Date.now()).key).toBe('all');
    expect(ageInYears('2017-12-04', Date.parse('2026-12-03T12:00:00Z'))).toBe(8);
    expect(ageInYears('2017-12-03', Date.parse('2026-12-03T12:00:00Z'))).toBe(9);
  });

  it('proposes the region a tap falls in (tech §11.1)', () => {
    const front = currentOutline('all', 'front');
    expect(regionAt(front, 0.5, 0.1)).toBe('face');
    expect(regionAt(front, 0.5, 0.03)).toBe('head');
    expect(regionAt(front, 0.5, 0.17)).toBe('neck');
    expect(regionAt(front, 0.5, 0.28)).toBe('chest');
    expect(regionAt(front, 0.5, 0.45)).toBe('abdomen');
    expect(regionAt(front, 0.5, 0.56)).toBe('genital-area');
    expect(regionAt(front, 0.27, 0.35)).toBe('arms');
    expect(regionAt(front, 0.23, 0.55)).toBe('hands');
    expect(regionAt(front, 0.4, 0.75)).toBe('legs');
    expect(regionAt(front, 0.4, 0.94)).toBe('feet');
    expect(regionAt(front, 0.05, 0.05)).toBeNull();
    const back = currentOutline('all', 'back');
    expect(regionAt(back, 0.5, 0.35)).toBe('back');
    expect(regionAt(back, 0.5, 0.55)).toBe('buttocks');
    const left = currentOutline('all', 'left');
    expect(regionAt(left, 0.44, 0.1)).toBe('face');
    expect(regionAt(left, 0.41, 0.3)).toBe('chest');
    expect(regionAt(left, 0.6, 0.4)).toBe('back');
    const right = currentOutline('all', 'right');
    expect(regionAt(right, 0.59, 0.3)).toBe('chest');
    const head = currentOutline('all', 'head');
    expect(regionAt(head, 0.5, 0.5)).toBe('face');
    expect(regionAt(head, 0.5, 0.95)).toBe('neck');
    expect(regionAt(head, 0.21, 0.47)).toBe('head');
  });

  it('MOB-BODY-11 places a mark for every region of every outline inside that region, without a tap', () => {
    for (const o of OUTLINES)
      for (const r of regionsOf(o)) {
        const a = anchorOf(o, r)!;
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.x).toBeLessThanOrEqual(1);
        expect(regionAt(o, a.x, a.y)).toBe(r);
      }
  });

  it('draws every region inside its outline box', () => {
    for (const o of OUTLINES)
      for (const r of o.regions)
        for (const [x, y] of r.polygon) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(o.width);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(o.height);
        }
    expect(pointInPolygon([1, 1], [[0, 0], [2, 0], [2, 2], [0, 2]])).toBe(true);
  });
});
