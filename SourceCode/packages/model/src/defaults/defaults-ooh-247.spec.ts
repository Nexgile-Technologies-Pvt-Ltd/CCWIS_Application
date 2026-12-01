import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const form = () => PRODUCT_DEFAULTS.forms.find((f) => f.key === 'casework.social-history')!;
const field = (key: string) =>
  form()
    .sections.flatMap((s) => s.fields)
    .find((f) => f.key === key)!;

/** Increment 247 (OOH-37; part B, B11): the social history per child, its sub-sections and details. */
describe('increment 247 social history defaults', () => {
  it('v2 needs a child from the case, so each child has one current record', () => {
    expect(form().version).toBe(2);
    expect(field('child')).toMatchObject({ type: 'select', codeTable: 'case-persons', required: true });
    const persons = (t: string) => (t === 'case-persons' ? ['SYN-CHILD-1'] : []);
    const answers = { placement: 'SYN a', familyHistory: 'SYN b', childDescription: 'SYN c' };
    expect(validateResponse(form(), answers, persons).map((e) => e.field)).toEqual(['child']);
    expect(validateResponse(form(), { ...answers, child: 'SYN-OTHER' }, persons).map((e) => e.field)).toEqual(
      ['child'],
    );
    expect(validateResponse(form(), { ...answers, child: 'SYN-CHILD-1' }, persons)).toEqual([]);
  });

  it('B11: four sub-sections, each with an icon, in order', () => {
    const sub = form().sections.filter((s) => s.icon);
    expect(sub.map((s) => [s.label, s.icon])).toEqual([
      ['Necessitate Placement', 'home'],
      ['Family History', 'groups'],
      ['Description of Child on entry', 'person'],
      ['Details', 'school'],
    ]);
  });

  it('B11: the three required narratives carry the labels word for word', () => {
    expect(
      ['placement', 'familyHistory', 'childDescription'].map((k) => [field(k).label, field(k).required]),
    ).toEqual([
      [
        'Describe What Happened to Necessitate Placement (include events, dates, persons involved, and effectiveness of prevention efforts.)',
        true,
      ],
      [
        'Family History (include family relations, living arrangement history, previous agency contacts, past and current legal/court involvement, substance abuse and mental health history, educational and employment experience, etc.)',
        true,
      ],
      [
        'Description of child on entry (include physical description, distinguishing features, personality, positive attributes and strengths and limitations, likes/dislikes, special talents, limitations or behaviors towards placement, etc.)',
        true,
      ],
    ]);
  });

  it('B11: Details holds the three read-only school grids with their columns, each mapped to an Education attribute', () => {
    const details = form().sections.find((s) => s.key === 'details')!;
    expect(details.fields.map((g) => [g.type, g.readOnly, g.required ?? false])).toEqual([
      ['grid', true, false],
      ['grid', true, false],
      ['grid', true, false],
    ]);
    expect(details.fields.map((g) => g.columns!.map((c) => c.label))).toEqual([
      [
        'Type of Class',
        'Address',
        'Telephone Number',
        'School Setting',
        'Grade',
        'Date Last attended',
        'School Exit Date',
      ],
      [
        'School Name',
        'Entry Date',
        'Exit Date',
        'Behavioral Problems',
        'Quarterly Grades',
        'School Schedule',
      ],
      [
        'School Name',
        'School Address',
        'Telephone',
        'Current Grade',
        'Entry Date',
        'Exit Date',
        'Exit Reason',
      ],
    ]);
    expect(details.fields[0]!.label).toBe('School Attended at Time of Placement');
    expect(details.fields.map((g) => g.prefillRows)).toEqual([
      'child.education.at-placement',
      'child.education',
      'child.education',
    ]);
    const tables = new Set(PRODUCT_DEFAULTS.codeTables.map((t) => t.key));
    for (const c of details.fields.flatMap((g) => g.columns!)) {
      expect(c.prefill, c.key).toBeTruthy();
      expect(c.readOnly, c.key).toBe(true);
      if (c.codeTable) expect(tables.has(c.codeTable), c.codeTable).toBe(true);
    }
  });

  it('the school grids are not answers: a response without them is valid, and there is no approval', () => {
    expect(form().sections.some((s) => s.approval)).toBe(false);
    const ok = validateResponse(
      form(),
      { child: 'SYN-CHILD-1', placement: 'SYN a', familyHistory: 'SYN b', childDescription: 'SYN c' },
      (t) => (t === 'case-persons' ? ['SYN-CHILD-1'] : []),
    );
    expect(ok).toEqual([]);
  });
});
