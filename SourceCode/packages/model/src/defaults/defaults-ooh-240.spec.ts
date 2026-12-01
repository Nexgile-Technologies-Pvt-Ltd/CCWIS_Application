import { formFields, validateResponse } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';
import { TRANSITION_PLAN_SECTIONS } from './transition-plan.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const form = () => PRODUCT_DEFAULTS.forms.find((f) => f.key === 'casework.transition-plan')!;
const section = (key: string) => form().sections.find((s) => s.key === key)!;
const field = (s: string, key: string) => section(s).fields.find((f) => f.key === key)!;
const codes = (key: string) =>
  PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!.values.map((v) => v.label);

/** Increment 240 (OOH-47, OOH-48, OOH-49; part B, B14): the youth transition plan. */
describe('increment 240 youth transition plan', () => {
  it('the workflow: Draft, Pending, then the supervisor approves or returns it', () => {
    const wf = PRODUCT_DEFAULTS.workflows.find((w) => w.key === 'casework.transition-plan')!;
    expect(wf.initial).toBe('draft');
    expect(wf.states.find((s) => s.key === 'submitted')?.label).toBe('Pending');
    expect(wf.states.find((s) => s.key === 'approved')?.label).toBe('Approved');
    const submit = wf.transitions.find((t) => t.action === 'submit')!;
    expect(submit.guards).toEqual(['youth-age', 'required-answered', 'youth-signed-document']);
    expect(wf.transitions.find((t) => t.action === 'approve')?.approval).toBeDefined();
  });

  it('for youth 14 and over (a table)', () => {
    expect(
      evaluate(rule('casework.transition-plan-eligibility'), { plan: 'transition-plan' }).outputs[0],
    ).toEqual({ minAge: 14 });
  });

  it('the left domain menu: eleven pages with an icon, two headings, and a message per Save', () => {
    expect(form().sections.map((s) => s.key)).toEqual([...TRANSITION_PLAN_SECTIONS]);
    expect(form().sections.map((s) => s.label)).toEqual([
      'SUMMARY',
      'EDUCATION',
      'EMPLOYMENT',
      'TRANSPORTATION',
      'DOCUMENTATION',
      'FINANCIAL EMPOWERMENT',
      'SAFE & STABLE Housing',
      'Community, Culture & Social Life',
      'SELF-CARE & HEALTH',
      'PERMANENT & SUPPORTIVE CONNECTIONS',
      'YTP MEETING',
    ]);
    expect(form().sections.every((s) => s.icon)).toBe(true);
    const menu = evaluate(rule('casework.transition-plan-menu'), { plan: 'transition-plan' }).outputs;
    expect(menu.map((m) => m['section'])).toEqual([...TRANSITION_PLAN_SECTIONS]);
    const group = (s: string) => menu.find((m) => m['section'] === s)!['group'];
    expect([group('education'), group('employment')]).toEqual([
      'EDUCATION & EMPLOYMENT',
      'EDUCATION & EMPLOYMENT',
    ]);
    expect(group('self-care')).toBe('WELL-BEING & CIVIC ENGAGEMENT');
    const message = (s: string) => menu.find((m) => m['section'] === s)!['savedMessage'];
    expect(message('education')).toBe('Education details entered successfully');
    expect(message('employment')).toBe('Employment details entered successfully');
    expect(message('transportation')).toBe('Transportation entered successfully');
    expect(message('documentation')).toBe('Documentation details entered successfully');
    expect(message('self-care')).toBe('Health details entered successfully');
    expect(message('meeting')).toBe('YTP Meeting details entered successfully');
  });

  it('B14 fields word for word, with the required ones', () => {
    expect(field('summary', 'genderIdentity').label).toBe('Gender Identity');
    expect(field('education', 'goal')).toMatchObject({ label: 'Education Goal', required: true });
    expect(field('education', 'moreSchool').required).toBe(true);
    expect(codes('ytp-applied-for')).toEqual([
      'Scholarships',
      'Internships',
      'FAFSA',
      'Education & Training Vouchers (ETV)',
    ]);
    expect(field('education', 'educationActions').columns!.map((c) => c.label)).toEqual([
      "What's Needed for Me to Meet My Goals?",
      'What Will I Need?',
      'Who will support?',
    ]);
    expect(field('employment', 'experience').columns!.map((c) => c.label)).toEqual([
      'EMPLOYER',
      'ADDRESS',
      'POSITION',
      'DATES OF EMPLOYMENT',
    ]);
    expect(codes('ytp-transport-mode')).toContain('Public Transportation');
    expect(codes('ytp-official-document')).toHaveLength(10);
    expect(codes('ytp-document-subcategory')[0]).toBe('Youth signed document');
    expect(codes('ytp-official-document')[0]).toBe('Birth Certificate');
    expect(
      field('documentation', 'documents')
        .columns!.map((c) => c.label)
        .slice(0, 3),
    ).toEqual(['OFFICIAL DOCUMENTS', 'DATE GIVEN TO YOUTH', 'WHERE IS IT STORED?']);
    for (const key of ['bankName', 'savingsGoal', 'savedAmount', 'budget', 'creditReviewed'])
      expect(field('financial', key).required).toBe(true);
    expect(field('self-care', 'lastAppointmentOn').required).toBe(true);
    expect(codes('ytp-permanency-plan')).toEqual([
      'Reunification',
      'Adoption',
      'Guardianship',
      'Another Planned Permanent Living Arrangement',
    ]);
  });

  it('the messages: coverage end date, sign dates and the youth signature', () => {
    const meeting = { ...form(), sections: [section('meeting')] };
    const problems = validateResponse(meeting, { youthSignedOriginal: false });
    expect(problems.map((p) => p.message)).toEqual(
      expect.arrayContaining([
        'Please enter valid Youth Sign Date',
        'Please enter valid Caseworker Sign Date',
        'Signature is required',
      ]),
    );
    // Signed on the original document: no drawn youth signature needed.
    expect(
      validateResponse(meeting, { youthSignedOriginal: true }).some((p) => p.field === 'youthSignature'),
    ).toBe(false);
    const health = { ...form(), sections: [section('self-care')] };
    const rows = validateResponse(health, {
      lastAppointmentOn: '2026-10-01',
      insurance: [{ kind: 'HEALTH', continues: 'no' }],
    });
    expect(rows.map((p) => p.message)).toContain('Please Select Anticipated end date of coverage');
  });

  it('every automatic field is a field of its section, with a source and an info text', () => {
    const fieldsOf = (s: string) => evaluate(rule('casework.transition-plan-fields'), { section: s }).outputs;
    const keys = new Set(formFields(form()).map((f) => f.key));
    let count = 0;
    for (const s of TRANSITION_PLAN_SECTIONS)
      for (const r of fieldsOf(s)) {
        count += 1;
        expect(section(s).fields.some((f) => f.key === r['field'])).toBe(true);
        expect(keys.has(String(r['field']))).toBe(true);
        expect(String(r['source'])).toMatch(/^(person|plan|health|permanency):.+/);
        expect(String(r['sourceLabel'])).toMatch(/^Automatic: /);
      }
    expect(count).toBeGreaterThanOrEqual(12);
    expect(fieldsOf('summary').map((r) => r['source'])).toEqual(
      expect.arrayContaining(['person:age', 'person:birthDate', 'person:gender']),
    );
    expect(fieldsOf('connections')[0]).toMatchObject({ source: 'permanency:primaryGoal' });
    const plan = (goal: string) =>
      evaluate(rule('casework.transition-plan-permanency'), { goal }).outputs[0]?.['plan'];
    expect([plan('adoption-relative'), plan('appla'), plan('relative')]).toEqual([
      'adoption',
      'appla',
      undefined,
    ]);
  });
});
