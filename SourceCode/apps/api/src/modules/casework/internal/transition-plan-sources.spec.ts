import { PRODUCT_DEFAULTS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import {
  cleanSection,
  fixedRows,
  forViewer,
  healthTypes,
  missingIn,
  resolveField,
  type TransitionPlanFieldRow,
  type TransitionPlanSourceContext,
  userSection,
} from './transition-plan-sources.js';

const row = (source: string, field = 'f'): TransitionPlanFieldRow => ({
  section: 's',
  field,
  source,
  sourceLabel: `Automatic: ${source}`,
});
const ctx = (over: Partial<TransitionPlanSourceContext> = {}): TransitionPlanSourceContext => ({
  name: 'SYN Youth',
  age: 15,
  birthDate: '2011-03-04',
  gender: 'Female',
  school: 'SYN High School',
  timeFrame: '0–60 days: 2026-09-01 – 2026-10-31',
  health: {
    condition: [{ type: 'condition', description: 'SYN asthma', provider: null }],
    provider: [
      { type: 'provider', description: 'SYN Clinic', provider: 'Dr SYN One' },
      { type: 'provider', description: 'SYN Dental', provider: null },
      { type: 'provider', description: 'SYN Eye Centre', provider: 'Dr SYN Two' },
    ],
  },
  healthPermission: 'person.sensitive.read',
  permanency: { primaryGoal: 'Adoption' },
  ...over,
});
const form = () => PRODUCT_DEFAULTS.forms.find((f) => f.key === 'casework.transition-plan')!;

/** Increment 240 (B14, OOH-48): the youth transition plan's automatic fields and page rules. */
describe('transition plan sources', () => {
  it('reads the person record, the range and the permanency plan', () => {
    expect(resolveField(row('person:age'), ctx())).toMatchObject({ status: 'ok', text: '15' });
    expect(resolveField(row('person:birthDate'), ctx()).text).toBe('2011-03-04');
    expect(resolveField(row('person:gender'), ctx()).text).toBe('Female');
    expect(resolveField(row('person:name'), ctx()).text).toBe('SYN Youth');
    expect(resolveField(row('person:school'), ctx({ school: null })).status).toBe('empty');
    expect(resolveField(row('plan:timeFrame'), ctx()).text).toMatch(/^0–60 days/);
    expect(resolveField(row('permanency:primaryGoal'), ctx()).text).toBe('Adoption');
    expect(resolveField(row('permanency:primaryGoal'), ctx({ permanency: null })).status).toBe('empty');
  });

  it('reads health records: all of a type, the first provider and the others', () => {
    expect(resolveField(row('health:condition'), ctx()).text).toBe('SYN asthma');
    expect(resolveField(row('health:provider-first'), ctx()).text).toBe('SYN Clinic · Dr SYN One');
    expect(resolveField(row('health:provider-rest'), ctx()).text).toBe(
      'SYN Dental\nSYN Eye Centre · Dr SYN Two',
    );
    expect(resolveField(row('health:allergy'), ctx()).status).toBe('empty');
    expect(
      healthTypes([row('health:provider-first'), row('health:provider-rest'), row('health:allergy')]),
    ).toEqual(['provider', 'allergy']);
  });

  it('health needs the sensitive read, when read and when shown', () => {
    const denied = resolveField(row('health:condition'), ctx({ health: null }));
    expect(denied).toMatchObject({ status: 'no-access', text: null, permission: 'person.sensitive.read' });
    const stored = resolveField(row('health:condition'), ctx());
    expect(forViewer(stored, new Set())).toMatchObject({ status: 'no-access', text: null });
    expect(forViewer(stored, new Set(['person.sensitive.read'])).text).toBe('SYN asthma');
    expect(forViewer(resolveField(row('person:age'), ctx()), new Set()).text).toBe('15');
  });

  it('a page keeps only its user fields, with checkboxes as booleans', () => {
    const summary = userSection(form(), 'summary', new Set(['age', 'birthDate']))!;
    expect(summary.fields.some((f) => f.key === 'age')).toBe(false);
    expect(summary.fields.some((f) => f.key === 'dreams')).toBe(true);
    const meeting = userSection(form(), 'meeting', new Set())!;
    const clean = cleanSection(meeting.fields, { facilitatedBy: 'SYN Worker', stray: 'x' });
    expect(clean).toEqual({ facilitatedBy: 'SYN Worker', youthSignedOriginal: false });
    expect(userSection(form(), 'nothing', new Set())).toBeNull();
  });

  it('fixed-row grids keep one row per code value, in order, with what was entered', () => {
    const rows = fixedRows(
      'document',
      ['Birth Certificate', 'Passport'],
      [
        { document: 'Passport', storedAt: 'SYN safe box' },
        { document: 'Library card', storedAt: 'SYN drawer' },
      ],
    );
    expect(rows).toEqual([
      { document: 'Birth Certificate' },
      { document: 'Passport', storedAt: 'SYN safe box' },
    ]);
  });

  it('the required answers a page lacks, with the B14 messages', () => {
    expect(missingIn(form(), 'education', {})).toEqual([
      'Education Goal is required',
      'Attending More School After High School? is required',
    ]);
    expect(missingIn(form(), 'meeting', { youthSignedOriginal: true })).toEqual([
      'Please enter valid Youth Sign Date',
      'Caseworker Signature is required',
      'Please enter valid Caseworker Sign Date',
    ]);
    expect(missingIn(form(), 'housing', {})).toEqual([]);
  });
});
