import { evaluate } from '@ccwis/engine-rules';
import { NYTD_MAPPING, NYTD_PARAMETERS, NYTD_VALIDATION } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { birthdayAt, deriveNytdYouth, fiscalYear, type NytdContext, type NytdYouth } from './nytd-derive.js';
import { participationOf, summariseNytd, validateNytd } from './nytd-validate.js';
import { buildNytdXml, periodCode } from './nytd-xml.js';

/** NYTD derivation, compliance rules and file shape (45 CFR 1356.81–1356.85; increment 159). Synthetic. */
const ctx = (periodStart = '2026-04-01', periodEnd = '2026-09-30'): NytdContext => ({
  periodStart,
  periodEnd,
  map: (element, code) => {
    const out = evaluate(NYTD_MAPPING, { element, code }).outputs[0];
    return out ? String(out['value']) : null;
  },
  parameter: (setting) => Number(evaluate(NYTD_PARAMETERS, { setting }).outputs[0]?.['value'] ?? 0),
  agencyCode: '27',
  localAgency: '27053',
});
const youth = (over: Partial<NytdYouth> & { birthDate: string }): NytdYouth => ({
  personId: 'SYN-Y',
  demographics: {
    id: 'SYN-Y',
    birthDate: over.birthDate,
    birthDateEstimated: false,
    sex: 'f',
    races: ['black'],
    ethnicity: 'not-hispanic',
    tribalAffiliation: null,
    deathDate: null,
  },
  wellbeing: undefined,
  episodes: [],
  services: [],
  surveys: [],
  ...over,
});
const inCareSince = (d: string) => [{ removedAt: new Date(`${d}T12:00:00Z`), exitAt: null }];
const participated = (on: string, extra: Record<string, unknown> = {}) => ({
  surveyedOn: on,
  answers: { surveyedOn: on, reportingStatus: 'participated', ...extra },
});

describe('NYTD populations and cohorts', () => {
  it('works out fiscal years and birthdays', () => {
    expect(fiscalYear('2025-10-01')).toBe(2026);
    expect(fiscalYear('2026-09-30')).toBe(2026);
    expect(birthdayAt('2008-02-29', 17)).toBe('2025-02-28');
    expect(periodCode('2025-10-01')).toBe('2026A');
    expect(periodCode('2026-04-01')).toBe('2026B');
  });

  it('puts a youth with an agency IL service in the served population, not one with another source', () => {
    const served = deriveNytdYouth(
      youth({
        birthDate: '2010-01-05',
        services: [
          {
            providedOn: '2026-05-02',
            category: 'mentoring',
            source: 'agency-paid',
            adjudicatedDelinquent: 'no',
          },
        ],
      }),
      ctx(),
      'R1',
    );
    expect(served?.populations).toEqual(['served']);
    expect(served?.elements).toMatchObject({
      '1': '27',
      '2': '202609',
      '5': 'female',
      '8': 'yes',
      '29': 'yes',
      '20': 'no',
    });
    const other = deriveNytdYouth(
      youth({
        birthDate: '2010-01-05',
        services: [
          { providedOn: '2026-05-02', category: 'mentoring', source: 'other', adjudicatedDelinquent: null },
        ],
      }),
      ctx(),
      'R2',
    );
    expect(other).toBeNull();
  });

  it('selects the baseline cohort at 17 in foster care in a cohort year only', () => {
    const y = youth({ birthDate: '2009-06-10', episodes: inCareSince('2025-01-01') });
    expect(deriveNytdYouth(y, ctx(), 'R')?.survey).toBe('baseline');
    // FY2025 is not a cohort year (2011 and every third year: 2023, 2026).
    const y2 = youth({ birthDate: '2008-06-10', episodes: inCareSince('2024-01-01') });
    expect(deriveNytdYouth(y2, ctx('2025-04-01', '2025-09-30'), 'R')).toBeNull();
    // Not in care on the birthday.
    expect(deriveNytdYouth(youth({ birthDate: '2009-06-10' }), ctx(), 'R')).toBeNull();
  });

  it('selects the follow-up at 19 after a baseline taken part in', () => {
    const y = youth({
      birthDate: '2006-06-01',
      surveys: [participated('2023-06-20'), participated('2025-07-01', { employedFullTime: 'yes' })],
    });
    const d = deriveNytdYouth(y, ctx('2025-04-01', '2025-09-30'), 'R')!;
    expect(d.survey).toBe('followup');
    expect(d.elements).toMatchObject({
      '34': 'youth participated',
      '35': '2025-07-01',
      '36': 'no',
      '37': 'yes',
    });
    const declined = youth({
      birthDate: '2006-06-01',
      surveys: [{ surveyedOn: '2023-06-20', answers: { reportingStatus: 'declined' } }],
    });
    expect(deriveNytdYouth(declined, ctx('2025-04-01', '2025-09-30'), 'R')).toBeNull();
  });
});

describe('NYTD compliance rules', () => {
  it('reports missing, conditional, late and out-of-range values element by element', () => {
    const y = youth({
      birthDate: '2009-05-01',
      episodes: inCareSince('2025-01-01'),
      surveys: [participated('2026-07-30', { children: 'no', marriedAtBirth: 'yes', otherInsurance: 'yes' })],
    });
    const d = deriveNytdYouth(y, ctx(), 'R')!;
    expect(d.window).toBe('late');
    const errors = validateNytd(d, NYTD_VALIDATION);
    const on = (n: number) => errors.filter((e) => e.element === n).map((e) => e.kind);
    expect(on(35)).toEqual(['inconsistent']);
    expect(on(53)).toEqual(['inconsistent']);
    expect(on(56)).toEqual(['missing']);
    expect(on(37)).toEqual(['missing']);
    expect(on(14)).toEqual([]);
    const bad = { ...d, elements: { ...d.elements, '5': 'x' } };
    expect(validateNytd(bad, NYTD_VALIDATION).find((e) => e.element === 5)?.kind).toBe('invalid');
  });

  it('flags outcomes reported for a youth who did not participate', () => {
    const y = youth({
      birthDate: '2009-06-10',
      episodes: inCareSince('2025-01-01'),
      surveys: [{ surveyedOn: '2026-06-20', answers: { reportingStatus: 'declined', homeless: 'no' } }],
    });
    const d = deriveNytdYouth(y, ctx(), 'R')!;
    const errors = validateNytd(d, NYTD_VALIDATION);
    expect(errors.map((e) => [e.element, e.kind])).toEqual([[49, 'inconsistent']]);
    expect(participationOf([{ youth: d }], { inCare: 80, discharged: 60 })[0]).toMatchObject({
      population: 'baseline',
      youth: 1,
      participated: 0,
      met: false,
    });
  });

  it('summarises the error-free standard and writes every element with its CFR number', () => {
    const d = deriveNytdYouth(
      youth({
        birthDate: '2010-01-05',
        services: [
          {
            providedOn: '2026-05-02',
            category: 'mentoring',
            source: 'agency-paid',
            adjudicatedDelinquent: null,
          },
        ],
      }),
      ctx(),
      'R1',
    )!;
    const errors = validateNytd(d, NYTD_VALIDATION);
    const s = summariseNytd([{ youth: d, errors }], 90);
    expect(s.find((x) => x.element === 17)).toMatchObject({
      applicable: 1,
      inError: 1,
      withinThreshold: false,
    });
    expect(s.find((x) => x.element === 37)).toMatchObject({ applicable: 0, withinThreshold: true });
    const xml = buildNytdXml({
      agencyCode: '27',
      periodStart: '2026-04-01',
      periodEnd: '2026-09-30',
      records: [{ recordNumber: 'R1', populations: d.populations, elements: d.elements }],
    });
    expect(xml).toContain('<nytd_file state="27" report_period="2026B"');
    expect(xml).toContain('<element number="29" cfr="1356.83(g)(29)" name="Mentoring">yes</element>');
    expect(xml).toContain('<element number="17" cfr="1356.83(g)(17)" name="Adjudicated delinquent"/>');
    expect(xml.match(/<element /g)).toHaveLength(58);
  });
});
