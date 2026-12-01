import type { FormDefinition } from '@ccwis/engine-forms';
import { CANS_F } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { assessmentBlocks, type AssessmentPdfInput, renderAssessmentPdf } from './assessment-pdf.js';
import { answerText, formatInstant, maskSsn, WITHHELD } from './pdf-format.js';
import { pdfText } from './pdf-text.fixture.js';

/** Increment 223: the assessment PDF renderer, with synthetic forms and answers only. */
const SIG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const EXAMPLE: FormDefinition = {
  key: 'assessment.example-pdf',
  version: 1,
  stepper: true,
  sections: [
    {
      key: 'about',
      label: 'About the family',
      icon: 'identification',
      fields: [
        { key: 'intro', label: 'Read first', type: 'guidance', text: 'SYN guidance paragraph.' },
        { key: 'visitDate', label: 'Visit date', type: 'date' },
        { key: 'housing', label: 'Housing', type: 'select', codeTable: 'syn-housing' },
        {
          key: 'housingOther',
          label: 'Other housing',
          type: 'text',
          visibleWhen: { field: 'housing', equals: 'other' },
        },
        { key: 'ssn', label: 'Head of household SSN', type: 'ssn' },
        { key: 'health', label: 'Health notes', type: 'textarea', sensitivity: 'health' },
        {
          key: 'need1',
          label: 'Need item one',
          type: 'rating',
          scale: {
            showValues: true,
            anchors: [
              { value: 0, label: 'No evidence' },
              { value: 1, label: 'Monitor' },
              { value: 2, label: 'Act' },
              { value: 3, label: 'Act now' },
            ],
          },
        },
        { key: 'narrative', label: 'Narrative', type: 'textarea' },
      ],
    },
    {
      key: 'members',
      label: 'Household members',
      icon: 'people',
      repeat: { persons: 'case.persons', personLabel: 'Member', addLabel: 'Add member' },
      fields: [
        { key: 'phone', label: 'Phone', type: 'phone' },
        { key: 'employed', label: 'Employed', type: 'checkbox' },
        {
          key: 'employer',
          label: 'Employer',
          type: 'text',
          visibleWhen: { field: 'employed', equals: true },
        },
      ],
    },
    {
      key: 'plan',
      label: 'Safety plan',
      icon: 'assessment',
      fields: [
        {
          key: 'steps',
          label: 'Plan steps',
          type: 'grid',
          columns: [
            { key: 'step', label: 'Step', type: 'text' },
            { key: 'who', label: 'Who', type: 'select', optionsFrom: 'case.persons' },
            { key: 'signed', label: 'Signature', type: 'signature' },
          ],
        },
        {
          key: 'docs',
          label: 'Required documents',
          type: 'checklist',
          documents: [
            { key: 'agencyForm', label: 'Completed agency form' },
            { key: 'report', label: 'School report' },
          ],
        },
      ],
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: 'verified_user',
      approval: true,
      fields: [{ key: 'caseworkerSignature', label: 'Caseworker Signature', type: 'signature' }],
    },
  ],
};

const LABELS: Record<string, Record<string, string>> = {
  'syn-housing': { rent: 'Rents a home', other: 'Other' },
  'case.persons': { 'SYN-P1': 'Avery Synthetic', 'SYN-P2': 'Blake Synthetic' },
  'case.children': { 'SYN-P2': 'Blake Synthetic' },
  'assessment-status': { approved: 'Approved' },
};

const LONG = 'SYN long narrative text that wraps across several lines of the page. '.repeat(30);

function input(over: Partial<AssessmentPdfInput> = {}): AssessmentPdfInput {
  return {
    title: 'Example Assessment',
    caseLabel: 'Case number',
    caseNumber: 'SYN-C-0001',
    persons: ['Avery Synthetic'],
    status: 'approved',
    statusLabel: 'Approved',
    submittedAt: '2026-10-20T18:30:00.000Z',
    decidedAt: '2026-10-21T15:05:00.000Z',
    worker: 'Casey Worker',
    supervisor: 'Morgan Supervisor',
    decidedBy: 'Morgan Supervisor',
    supervisorComments: 'SYN looks complete.',
    reviewedOn: '2026-10-21',
    supervisorSignature: SIG,
    result: null,
    history: [{ at: '2026-10-21T15:05:00.000Z', by: 'Morgan Supervisor', status: 'approved' }],
    definition: EXAMPLE,
    answers: {
      visitDate: '2026-10-19',
      housing: 'rent',
      housingOther: 'SYN hidden answer',
      ssn: '900-00-1234',
      health: 'SYN health detail',
      need1: 3,
      narrative: LONG,
      members: [
        { person: 'SYN-P1', phone: '555-0100', employed: false, employer: 'SYN hidden employer' },
        { person: 'SYN-P2', phone: '555-0101', employed: true, employer: 'SYN Employer Co' },
      ],
      steps: [{ step: 'SYN call the worker', who: 'SYN-P2', signed: SIG }],
      docs: [{ source: 'agencyForm', received: true, name: 'syn-form.pdf' }],
      caseworkerSignature: SIG,
    },
    label: (t, k) => LABELS[t]?.[k] ?? k,
    reveal: false,
    timeZone: 'America/Chicago',
    generatedAt: new Date('2026-11-04T16:00:00.000Z'),
    confidentiality: 'CONFIDENTIAL: SYN line.',
    ...over,
  };
}

describe('assessment PDF (increment 223)', () => {
  it('writes a valid PDF whose text holds the record, the questions and the answers', async () => {
    const bytes = await renderAssessmentPdf(input());
    expect(Buffer.from(bytes.slice(0, 5)).toString('latin1')).toBe('%PDF-');
    const { text, pages } = await pdfText(bytes);
    const flat = text.replace(/\s+/g, ' ');
    for (const expected of [
      'Example Assessment',
      'SYN-C-0001',
      'Avery Synthetic',
      'Approved',
      'Casey Worker',
      'Morgan Supervisor',
      'SYN looks complete.',
      'Step 1 of 4: About the family',
      'Visit date',
      '10/19/2026',
      'Rents a home',
      '3 - Act now',
      'Member 2: Blake Synthetic',
      'SYN Employer Co',
      'SYN call the worker',
      'Completed agency form',
      'syn-form.pdf',
      'Signed by Morgan Supervisor on 10/21/2026, 10:05 AM',
      'History',
      'CONFIDENTIAL: SYN line.',
      'Generated 11/04/2026, 10:00 AM',
      `Page 1 of ${pages}`,
    ])
      expect(flat).toContain(expected);
    expect(pages).toBeGreaterThan(1);
    expect(flat).toContain(`Page ${pages} of ${pages}`);
  });

  it('leaves out hidden answers and masks sensitive ones unless the reader may see them', async () => {
    const masked = (await pdfText(await renderAssessmentPdf(input()))).text;
    expect(masked).not.toContain('SYN hidden answer');
    expect(masked).not.toContain('SYN hidden employer');
    expect(masked).not.toContain('900-00-1234');
    expect(masked).toContain('***-**-1234');
    expect(masked).not.toContain('SYN health detail');
    expect(masked).toContain(WITHHELD);
    const revealed = (await pdfText(await renderAssessmentPdf(input({ reveal: true })))).text;
    expect(revealed).toContain('900-00-1234');
    expect(revealed).toContain('SYN health detail');
  });

  it('prints signatures as images, and "Signed by" when there is no image', async () => {
    const blocks = assessmentBlocks(input());
    const sigs = blocks.filter((b) => b.kind === 'signature');
    expect(sigs.map((s) => s.kind === 'signature' && s.image !== null)).toEqual([true, true, true]);
    const typed = assessmentBlocks(
      input({ supervisorSignature: 'typed', answers: { caseworkerSignature: 'x' } }),
    );
    const captions = typed.flatMap((b) => (b.kind === 'signature' ? [b.caption] : []));
    expect(captions).toContain('Signed by Casey Worker on 10/20/2026, 1:30 PM');
  });

  it('a CANS form prints its ratings per child and the summary sheet', async () => {
    const children = CANS_F.sections.find((s) => s.key === 'children')!;
    const rating = children.fields.find((f) => f.type === 'rating')!;
    const bytes = await renderAssessmentPdf(
      input({
        title: 'CANS-F',
        definition: CANS_F,
        answers: { noCaregiver: true, children: [{ person: 'SYN-P2', [rating.key]: 3 }] },
      }),
    );
    const flat = (await pdfText(bytes)).text.replace(/\s+/g, ' ');
    expect(flat).toContain('Child 1: Blake Synthetic');
    expect(flat).toContain('Summary Sheet');
    expect(flat).toContain('Immediate/Intensive Action Needed');
    expect(flat).toContain(`${rating.label} - Child 1`); // the summary sheet's item
    expect(flat).toContain('Actionable needs 0 action, 1 immediate');
  });

  it('formats values: masks, money, ratings without numbers and times in the agency zone', () => {
    const ctx = { label: (_t: string, k: string) => k, reveal: false, timeZone: 'America/New_York' };
    expect(maskSsn('900001234')).toBe('***-**-1234');
    expect(answerText({ key: 'a', label: 'A', type: 'currency' }, 123456, ctx)).toBe('$1,234.56');
    expect(answerText({ key: 'd', label: 'D', type: 'datetime' }, '2026-10-20T14:30', ctx)).toBe(
      '10/20/2026 2:30 PM',
    );
    const scale = {
      anchors: [
        { value: 1, label: 'No' },
        { value: 5, label: 'Yes' },
      ],
    };
    expect(answerText({ key: 'r', label: 'R', type: 'rating', scale }, 5, ctx)).toBe('Yes');
    expect(answerText({ key: 'i', label: 'I', type: 'number', sensitivity: 'income' }, 9, ctx)).toBe(
      WITHHELD,
    );
    expect(formatInstant('2026-11-04T16:00:00.000Z', 'America/New_York')).toBe('11/04/2026, 11:00 AM');
  });

  it('replaces characters the standard font cannot write instead of failing', async () => {
    const bytes = await renderAssessmentPdf(
      input({ answers: { narrative: 'Score ≥ 2 → refer; emoji 🙂 and 中文' }, definition: EXAMPLE }),
    );
    expect((await pdfText(bytes)).text).toContain('Score >= 2 -> refer; emoji ? and ??');
  });
});
