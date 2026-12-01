import { HEALTH_SUBSECTIONS } from '@ccwis/contracts';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key);
const keys = (key: string) => table(key)?.values.map((v) => v.key) ?? [];

describe('video 10 validation: Health sub-section defaults (216–218)', () => {
  it('every code table a sub-section field names exists, with values', () => {
    for (const d of HEALTH_SUBSECTIONS)
      for (const f of d.fields)
        if (f.table) expect(keys(f.table).length, `${d.kind}.${f.key} → ${f.table}`).toBeGreaterThan(0);
  });

  it('every record type a sub-section lists is a health-record-type value', () => {
    const types = keys('health-record-type');
    for (const d of HEALTH_SUBSECTIONS) for (const t of d.types) expect(types, d.kind).toContain(t);
    expect(types).toEqual(
      expect.arrayContaining(['condition', 'medication', 'pregnancy', 'behavioural-health']),
    );
  });

  it('each vaccine has its recommended schedule under the same key', () => {
    expect(keys('vaccine-schedule')).toEqual(keys('vaccine'));
  });

  it('the medical document types include the informed consent', () => {
    expect(keys('document-type-medical')).toContain('consent');
  });

  it('the out-of-home checklist recurs the physical yearly, dental every 6 months and vision yearly', () => {
    const ooh = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.ooh-requirements')!;
    const row = (item: string) => ooh.rules.find((r) => r.id === `ongoing-${item}`)?.then;
    expect(row('physical-yearly')).toMatchObject({ fact: 'health.exam-physical', recurrenceMonths: 12 });
    expect(row('dental-6-months')).toMatchObject({ fact: 'health.exam-dental', recurrenceMonths: 6 });
    expect(row('vision-yearly')).toMatchObject({ fact: 'health.exam-vision', recurrenceMonths: 12 });
    const facts = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'person.health-ooh-facts')!;
    expect(facts.rules.map((r) => r.then['fact'])).toEqual(
      expect.arrayContaining([
        'health.exam-5-day',
        'health.exam-medical',
        'health.exam-dental',
        'health.exam-vision',
        'health.medication',
      ]),
    );
  });
});
