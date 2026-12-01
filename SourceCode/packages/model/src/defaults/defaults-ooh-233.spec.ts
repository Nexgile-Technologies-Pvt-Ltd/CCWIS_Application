import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';
import { OOH_PHASES } from './ooh-requirements.js';

const table = () => PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.ooh-requirements')!;
const phase = (p: string) => evaluate(table(), { phase: p }).outputs;
const row = (p: string, item: string) => phase(p).find((o) => o['item'] === item)!;

/** Increment 233: the out-of-home requirements table (OOH-2, 3, 4; B6, B12, B15). */
describe('increment 233 out-of-home requirements', () => {
  it('is a registered COLLECT table keyed by phase', () => {
    expect(table()).toMatchObject({ version: 1, hitPolicy: 'COLLECT', inputs: ['phase'] });
    expect(phase('unknown')).toEqual([]);
  });

  it('OOH-2: the entry checklist in the walkthrough order', () => {
    expect(phase('entry').map((o) => o['item'])).toEqual([
      'facilitated-meeting-referral',
      'placement-request',
      'citizenship',
      'petition',
      'hearing',
      'court-order',
      'legal-custody',
      'removal',
      'placement',
      'safety-assessment',
      'health-information',
      'physical-5-day',
      'health-passport',
      'new-school',
      'best-interest',
    ]);
    expect(row('entry', 'physical-5-day')).toMatchObject({ anchor: 'removal', offsetDays: 5 });
    expect(row('entry', 'safety-assessment')).toMatchObject({ anchor: 'placement', countFrom: 'anchor' });
    expect(row('entry', 'petition')).toMatchObject({ countFrom: 'ever', offsetDays: null });
    expect(row('entry', 'new-school')).toMatchObject({ minAge: 5 });
  });

  it('OOH-3: the first 60 days count from the removal date; adjudication and disposition at 30', () => {
    const rows = phase('first-60');
    expect(rows.every((o) => o['anchor'] === 'removal' && o['countFrom'] === 'anchor')).toBe(true);
    expect(rows.filter((o) => o['offsetDays'] !== 60).map((o) => [o['item'], o['offsetDays']])).toEqual([
      ['adjudication', 30],
      ['disposition', 30],
    ]);
    expect(rows.map((o) => o['item'])).toContain('case-plan');
  });

  it('OOH-4, B12, B15: the ongoing recurrences', () => {
    const every = Object.fromEntries(phase('ongoing').map((o) => [o['item'], o['recurrenceMonths']]));
    expect(every).toMatchObject({
      'caseworker-visit': 1,
      'safety-assessment-6-month': 6,
      'cans-6-month': 6,
      'service-plan-review': 6,
      'case-plan-review': 6,
      'court-update': 6,
      documents: 0,
      'service-log': 0,
    });
    expect(row('ongoing', 'transition-plan')).toMatchObject({ minAge: 14 });
  });

  it('B6: the six placement next steps count from the placement', () => {
    const rows = phase('next-step');
    expect(rows).toHaveLength(6);
    expect(rows.every((o) => o['anchor'] === 'placement')).toBe(true);
  });

  it('every row has a known phase, a fact, a link and a unique item within its phase', () => {
    for (const p of OOH_PHASES) {
      const rows = phase(p);
      expect(new Set(rows.map((o) => o['item'])).size).toBe(rows.length);
      for (const o of rows) {
        expect(String(o['fact'])).toMatch(/^[a-z-]+\.[a-z0-9.|-]+$/);
        expect(String(o['link'])).toMatch(/^(case|person)\/[a-z-]+$/);
      }
    }
  });
});
