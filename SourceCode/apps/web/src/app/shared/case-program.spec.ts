import { describe, expect, it } from 'vitest';
import { caseProgramText } from './case-program';

const LABELS: Record<string, string> = {
  'guardianship-assistance': 'Guardianship assistance',
  'out-of-home': 'Out of Home',
};
const label = (k: string) => LABELS[k] ?? k;

describe('case program text (increment 276)', () => {
  it('joins the listed program areas in their order', () => {
    expect(
      caseProgramText(
        { programArea: 'out-of-home', programAreas: ['guardianship-assistance', 'out-of-home'] },
        label,
      ),
    ).toBe('Guardianship assistance, Out of Home');
  });

  it('falls back to the case program area', () => {
    expect(caseProgramText({ programArea: 'out-of-home' }, label)).toBe('Out of Home');
    expect(caseProgramText({ programArea: 'out-of-home', programAreas: [] }, label)).toBe('Out of Home');
  });
});
