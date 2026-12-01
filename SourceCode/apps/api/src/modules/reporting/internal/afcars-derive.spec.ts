import { describe, expect, it } from 'vitest';
import { deriveAfcarsRecord, summarise } from './afcars-derive.js';
import { at, child, ctx, episode } from './afcars.fixture.js';

describe('deriveAfcarsRecord', () => {
  it('maps a complete record to the 1355.44 response options without errors', () => {
    const r = deriveAfcarsRecord(child(), ctx);
    expect(r.errors).toEqual([]);
    expect(r.inPopulation).toBe(true);
    expect(r.elements).toMatchObject({
      'a.2': '2026-09',
      'b.1': '2019-03-03',
      'b.2': 'female',
      'b.7': { White: 'yes', Asian: 'yes', 'Black or African American': 'no' },
      'b.8': 'no',
      'b.18': 'yes',
      d: [{ d1: '2026-05-01', d2: '2026-05-02', d4: ['Neglect', "Caretaker's drug use"] }],
      e: [{ e1: '2026-05-01', e2: 'yes', e3: 'Relative foster family home' }],
      f: [{ f1: 'Reunify with parent(s) or legal guardian(s)', f2: '2026-05-20' }],
      g: [{ g1: null, g2: null, g3: 'Not applicable' }],
      'b.19': 2,
      'b.20': 1,
      'b.21': 1,
      // Only dates from the removal to the end of the period.
      'f.3': ['2026-08-01'],
      'f.4': ['2026-09-01'],
      visits: [
        { f5: '2026-05-15', f6: "Child's residence" },
        { f5: '2026-06-15', f6: 'Other location' },
      ],
    });
  });

  it('no siblings: 0, and the sibling elements that follow are blank', () => {
    const r = deriveAfcarsRecord(child({ siblings: { total: 0, inCare: 0, together: 0 } }), ctx);
    expect(r.elements).toMatchObject({ 'b.19': 0, 'b.20': null, 'b.21': null });
  });

  it('leaves missing data blank and reports it, never defaulting (1355.43(d))', () => {
    const r = deriveAfcarsRecord(
      child({
        demographics: {
          id: 'SYN-P1',
          birthDate: null,
          birthDateEstimated: false,
          tribalAffiliation: null,
          deathDate: null,
          sex: null,
          races: [],
          ethnicity: null,
        },
        plans: [],
      }),
      ctx,
    );
    expect(r.elements).toMatchObject({ 'b.1': null, 'b.2': null, 'b.7': null, 'b.8': null });
    expect(r.elements['f']).toEqual([{ f1: 'Permanency plan not established', f2: null }]);
    expect(r.errors.map((e) => `${e.element}:${e.kind}`)).toEqual([
      'b.1:missing',
      'b.2:missing',
      'b.7:missing',
      'b.8:missing',
    ]);
  });

  it('reports unmapped codes as invalid, late entries as tardy and an impossible birth date', () => {
    const r = deriveAfcarsRecord(
      child({
        demographics: {
          id: 'SYN-P1',
          birthDate: '2026-06-01',
          birthDateEstimated: false,
          tribalAffiliation: null,
          deathDate: null,
          sex: 'u',
          races: ['white'],
          ethnicity: 'hispanic',
        },
        episodes: [
          episode({
            recordedAt: at('2026-06-15'),
            reasons: ['prenatal-exposure'],
            exitAt: at('2026-08-01'),
            exitRecordedAt: at('2026-09-15'),
            exitReason: 'reunification',
          }),
        ],
      }),
      ctx,
    );
    expect(r.errors.map((e) => `${e.element}:${e.kind}`)).toEqual([
      'b.1:inconsistent',
      'b.2:missing',
      'd.2:tardy',
      'd.4:invalid',
      'g.2:tardy',
    ]);
    expect(r.elements['g']).toEqual([
      { g1: '2026-08-01', g2: '2026-09-15', g3: 'Reunify with parent(s)/legal guardian(s)', g4: null },
    ]);
  });

  it('a stay of 24 hours or less is outside the population; respite is not a living arrangement', () => {
    const short = deriveAfcarsRecord(
      child({
        episodes: [
          episode({
            exitAt: at('2026-05-01'),
            exitRecordedAt: at('2026-05-01'),
            exitReason: 'reunification',
          }),
        ],
      }),
      ctx,
    );
    expect(short.inPopulation).toBe(false);
    const respite = deriveAfcarsRecord(
      child({
        episodes: [
          episode({
            livingArrangements: [{ type: 'respite', startAt: at('2026-06-01'), endAt: at('2026-06-03') }],
          }),
        ],
      }),
      ctx,
    );
    expect(respite.elements['e']).toHaveLength(1);
  });

  it('a child who turned 18 before the period is exempt from the compliance counts', () => {
    expect(
      deriveAfcarsRecord(child({ demographics: { ...child().demographics!, birthDate: '2008-01-15' } }), ctx)
        .exempt,
    ).toBe(true);
    expect(
      deriveAfcarsRecord(child({ demographics: { ...child().demographics!, birthDate: '2008-06-15' } }), ctx)
        .exempt,
    ).toBe(false);
  });
});

describe('summarise', () => {
  it('counts records in error per element against the threshold; exit elements only where there is an exit', () => {
    const records = [
      ...Array.from({ length: 9 }, () => ({
        exempt: false,
        hasExit: false,
        permanencyExit: false,
        errors: [],
      })),
      {
        exempt: false,
        hasExit: true,
        permanencyExit: true,
        errors: [
          { element: 'b.2', kind: 'missing' as const, message: '' },
          { element: 'g.3', kind: 'missing' as const, message: '' },
        ],
      },
      {
        exempt: true,
        hasExit: false,
        permanencyExit: false,
        errors: [{ element: 'b.2', kind: 'missing' as const, message: '' }],
      },
    ];
    const s = summarise(records, 10);
    expect(s.find((e) => e.element === 'b.2')).toMatchObject({
      applicable: 10,
      inError: 1,
      percent: 10,
      withinThreshold: true,
    });
    expect(s.find((e) => e.element === 'g.3')).toMatchObject({
      applicable: 1,
      inError: 1,
      percent: 100,
      withinThreshold: false,
    });
  });
});
