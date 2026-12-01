import { describe, expect, it } from 'vitest';
import { drawSample, drawStratified } from './qa-sample.js';

const ids = Array.from({ length: 50 }, (_, i) => `SYN-${String(i).padStart(3, '0')}`);

describe('QA sample (increment 52)', () => {
  it('is reproducible from the seed, whatever the input order', () => {
    const a = drawSample(ids, 12345, 10);
    const b = drawSample([...ids].reverse(), 12345, 10);
    expect(a).toEqual(b);
    expect(a).toHaveLength(10);
    expect(new Set(a).size).toBe(10);
  });

  it('differs for another seed and stays within the candidates', () => {
    const a = drawSample(ids, 1, 10);
    const b = drawSample(ids, 2, 10);
    expect(a).not.toEqual(b);
    for (const id of [...a, ...b]) expect(ids).toContain(id);
  });

  it('takes every candidate when the pool is smaller than the sample', () => {
    expect(drawSample(['SYN-b', 'SYN-a', 'SYN-a'], 7, 10).sort()).toEqual(['SYN-a', 'SYN-b']);
    expect(drawSample([], 7, 10)).toEqual([]);
  });

  it('draws a fixed number from each group, reproducibly, whatever the group order (Q52-1)', () => {
    const groups = new Map([
      ['in-home', ['SYN-1', 'SYN-2', 'SYN-3']],
      ['child-protection', ['SYN-4', 'SYN-5']],
      ['kin', ['SYN-6']],
    ]);
    const sample = drawStratified(groups, 42, 2);
    expect(sample).toHaveLength(5);
    expect(sample.filter((id) => ['SYN-1', 'SYN-2', 'SYN-3'].includes(id))).toHaveLength(2);
    expect(sample).toContain('SYN-6');
    expect(drawStratified(new Map([...groups].reverse()), 42, 2)).toEqual(sample);
  });
});
