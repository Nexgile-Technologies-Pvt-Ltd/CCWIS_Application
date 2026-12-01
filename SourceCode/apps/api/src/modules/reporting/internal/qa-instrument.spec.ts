import { validateResponse } from '@ccwis/engine-forms';
import { QA_INSTRUMENT_CFSR, QA_ITEM_APPLICABILITY, QA_OUTCOME_ROLLUP } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import {
  applicabilityOf,
  forCase,
  instrumentItems,
  instrumentOutcomes,
  itemRatings,
  rollUp,
  seedFrom,
} from './qa-instrument.js';

const KEY = QA_INSTRUMENT_CFSR.key;
const rate = (overrides: Record<string, string>) =>
  Object.fromEntries(instrumentItems(QA_INSTRUMENT_CFSR).map((i) => [i.key, overrides[i.key] ?? 'strength']));

describe('QA review instruments (increment 163)', () => {
  it('the product default has seven outcomes and items 1 to 18', () => {
    expect(instrumentOutcomes(QA_INSTRUMENT_CFSR).map((o) => o.key)).toEqual([
      'safety-1',
      'safety-2',
      'permanency-1',
      'permanency-2',
      'well-being-1',
      'well-being-2',
      'well-being-3',
    ]);
    expect(instrumentItems(QA_INSTRUMENT_CFSR).map((i) => i.key)).toEqual(
      Array.from({ length: 18 }, (_, i) => `item-${i + 1}`),
    );
  });

  it('foster-care items do not apply to an in-home case; the form shows them as not applicable', () => {
    const inHome = applicabilityOf(QA_ITEM_APPLICABILITY, KEY, QA_INSTRUMENT_CFSR, {
      fosterCare: false,
      caseType: 'in-home',
    });
    expect(inHome['item-4']).toMatchObject({ applicable: false });
    expect(inHome['item-11']).toMatchObject({ applicable: false });
    expect(inHome['item-12']).toMatchObject({ applicable: true });
    const inCare = applicabilityOf(QA_ITEM_APPLICABILITY, KEY, QA_INSTRUMENT_CFSR, {
      fosterCare: true,
      caseType: 'in-home',
    });
    expect(Object.values(inCare).every((a) => a.applicable)).toBe(true);
    const form = forCase(QA_INSTRUMENT_CFSR, inHome);
    const fields = form.sections.flatMap((s) => s.fields);
    expect(fields.find((f) => f.key === 'item-4')).toMatchObject({ type: 'guidance' });
    expect(fields.some((f) => f.key === 'item-4-rationale')).toBe(false);
    expect(instrumentItems(form)).toHaveLength(10);
  });

  it('an area needing improvement needs its rationale', () => {
    const answers = { ...rate({ 'item-3': 'needs-improvement' }), findings: 'SYN: findings.' };
    const problems = validateResponse(QA_INSTRUMENT_CFSR, answers, () => [
      'strength',
      'needs-improvement',
      'not-applicable',
    ]);
    expect(problems.map((p) => p.field)).toEqual(['item-3-rationale']);
  });

  it('rolls item ratings up to outcome ratings with the decision table', () => {
    const app = applicabilityOf(QA_ITEM_APPLICABILITY, KEY, QA_INSTRUMENT_CFSR, {
      fosterCare: false,
      caseType: 'in-home',
    });
    const ratings = itemRatings(
      QA_INSTRUMENT_CFSR,
      app,
      rate({
        'item-1': 'needs-improvement',
        'item-3': 'needs-improvement',
        'item-4': 'strength',
        'item-16': 'not-applicable',
      }),
    );
    expect(ratings['item-4']).toMatchObject({ rating: 'not-applicable', applicable: false });
    const outcomes = rollUp(QA_OUTCOME_ROLLUP, KEY, QA_INSTRUMENT_CFSR, ratings);
    expect(outcomes['safety-1']).toMatchObject({ rating: 'not-achieved', needsImprovement: 1 });
    expect(outcomes['safety-2']).toMatchObject({ rating: 'partially-achieved', strengths: 1 });
    expect(outcomes['permanency-1']?.rating).toBe('not-applicable');
    expect(outcomes['well-being-1']).toMatchObject({ rating: 'substantially-achieved', applicable: 4 });
    expect(outcomes['well-being-2']?.rating).toBe('not-applicable');
  });

  it('the seed depends only on the cycle id', () => {
    const id = '0199c000-0000-7000-8000-000000016301';
    expect(seedFrom(id)).toBe(seedFrom(id));
    expect(seedFrom(id)).not.toBe(seedFrom('0199c000-0000-7000-8000-000000016302'));
    expect(seedFrom(id)).toBeGreaterThan(0);
    expect(seedFrom(id)).toBeLessThan(2 ** 31);
  });
});
