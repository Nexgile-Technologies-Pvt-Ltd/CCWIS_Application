import type { DecisionTable } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { type FormDefinition, type FormResponse, validateResponse } from './form.js';
import { definitionProblems, formProgress, missingRequired, sectionOf, stepStates } from './progress.js';
import { formFields, repeatGrid } from './repeat.js';
import { subjectIds } from './subjects.js';
import { summarise } from './summary.js';

// Increment 203: a synthetic stepper form with every new feature (generic wording, no licensed items).
const SCALE = {
  anchors: [
    { value: 0, label: 'None' },
    { value: 1, label: 'Monitor' },
    { value: 2, label: 'Act' },
    { value: 3, label: 'Act now' },
  ],
};
const POINTS: DecisionTable = {
  key: 'syn.points',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: ['need'],
  rules: ['0', '1', '2', '3'].map((a) => ({
    id: a,
    when: [{ any: true }, { eq: a }],
    then: { need: Number(a) },
  })),
};
const LEVEL: DecisionTable = {
  key: 'syn.level',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['need'],
  outputs: ['level'],
  rules: [
    { id: 'hi', when: [{ gte: 4 }], then: { level: 'high' } },
    { id: 'lo', when: [{ any: true }], then: { level: 'low' } },
  ],
};
const form: FormDefinition = {
  key: 'syn.stepper',
  version: 1,
  stepper: true,
  scoring: {
    points: 'syn.points',
    columns: [{ key: 'need', label: 'Need' }],
    items: [
      { key: 'r1', fields: ['r1'] },
      { key: 'r2', fields: ['r2'] },
    ],
    level: 'syn.level',
    fact: 'level',
    resolved: { points: POINTS, level: LEVEL },
  },
  sections: [
    {
      key: 'people',
      label: 'People',
      icon: 'people',
      required: true,
      repeat: { persons: 'case.persons', personLabel: 'Client', addLabel: 'Add another client' },
      fields: [
        {
          key: 'dob',
          label: 'Date of birth',
          type: 'date',
          fillFrom: { column: 'person', attribute: 'dob' },
        },
        { key: 'score', label: 'Coping', type: 'rating', scale: SCALE },
        { key: 'note', label: 'Note', type: 'text', requiredWhen: { field: 'score', between: [1, 3] } },
      ],
    },
    {
      key: 'items',
      label: 'Items',
      icon: 'list',
      fields: [
        { key: 'r1', label: 'Item 1', type: 'rating', scale: SCALE, required: true },
        {
          key: 'r1c',
          label: 'Item 1 comment',
          type: 'textarea',
          requiredWhen: { field: 'r1', between: [1, 3] },
        },
        { key: 'r2', label: 'Item 2', type: 'rating', scale: SCALE },
        { key: 'q1', label: 'Question 1', type: 'radio', codeTable: 'yes-no' },
        { key: 'q2', label: 'Question 2', type: 'radio', codeTable: 'yes-no' },
        {
          key: 'referral',
          label: 'Referral made',
          type: 'radio',
          codeTable: 'yes-no',
          visibleWhen: { anyOf: ['q1', 'q2'], equals: 'yes' },
          requiredWhen: { anyOf: ['q1', 'q2'], equals: 'yes' },
        },
      ],
    },
    {
      key: 'docs',
      label: 'Documents',
      icon: 'folder',
      fields: [
        {
          key: 'docs',
          label: 'Required documents',
          type: 'checklist',
          uploads: true,
          documents: [
            { key: 'report', label: 'Report card', required: true },
            { key: 'other', label: 'Other' },
          ],
        },
      ],
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: 'verified_user',
      approval: true,
      fields: [{ key: 'comments', label: 'Comments', type: 'textarea', required: true }],
    },
  ],
};
const yesNo = (t: string) =>
  t === 'yes-no' ? ['yes', 'no'] : t === 'case.persons' ? ['SYN-P1', 'SYN-P2'] : [];
const complete = {
  people: [{ person: 'SYN-P1', dob: '2010-01-02', score: 0 }],
  r1: 0,
  r2: 2,
  q1: 'no',
  q2: 'no',
  docs: [{ source: 'report', received: true }],
  comments: 'Done',
};

describe('conditions (increment 203)', () => {
  const def = (when: object): FormDefinition => ({
    key: 'c',
    version: 1,
    sections: [
      {
        key: 's',
        label: 'S',
        fields: [{ key: 'x', label: 'X', type: 'text', requiredWhen: when as never }],
      },
    ],
  });
  const needs = (when: object, response: FormResponse) =>
    validateResponse(def(when), response).some((e) => e.code === 'REQUIRED');
  it('in, between, all and any', () => {
    expect(needs({ field: 'a', in: ['p', 'q'] }, { a: 'q' })).toBe(true);
    expect(needs({ field: 'a', in: ['p', 'q'] }, { a: 'r' })).toBe(false);
    expect(needs({ field: 'n', between: [1, 3] }, { n: 3 })).toBe(true);
    expect(needs({ field: 'n', between: [1, 3] }, { n: 0 })).toBe(false);
    expect(needs({ field: 'n', between: [1, 3] }, { n: '2' })).toBe(false);
    const both = {
      all: [
        { field: 'a', equals: 'p' },
        { field: 'n', between: [1, 3] },
      ],
    };
    expect(needs(both, { a: 'p', n: 2 })).toBe(true);
    expect(needs(both, { a: 'p', n: 0 })).toBe(false);
    const either = {
      any: [
        { field: 'a', equals: 'p' },
        { field: 'n', between: [1, 3] },
      ],
    };
    expect(needs(either, { a: 'z', n: 1 })).toBe(true);
    expect(needs(either, { a: 'z', n: 0 })).toBe(false);
  });
});

describe('stepper form validation (increment 203)', () => {
  it('a complete response is valid', () => {
    expect(validateResponse(form, complete, yesNo)).toEqual([]);
  });

  it('a rating must be a point on its scale', () => {
    const e = validateResponse(form, { ...complete, r1: 5 }, yesNo);
    expect(e).toEqual([{ field: 'r1', code: 'INVALID', message: 'Item 1 is not a point on the scale' }]);
  });

  it('a comment is required when its rating is 1 to 3', () => {
    expect(validateResponse(form, { ...complete, r1: 2 }, yesNo)).toEqual([
      { field: 'r1c', code: 'REQUIRED', message: 'Item 1 comment is required' },
    ]);
    expect(validateResponse(form, { ...complete, r1: 2, r1c: 'Seen' }, yesNo)).toEqual([]);
  });

  it('any yes shows and requires the referral', () => {
    const e = validateResponse(form, { ...complete, q2: 'yes' }, yesNo);
    expect(e.map((x) => x.field)).toEqual(['referral']);
  });

  it('a checklist needs its required documents received, and known documents only', () => {
    expect(validateResponse(form, { ...complete, docs: [] }, yesNo)).toEqual([
      { field: 'docs.report.received', code: 'REQUIRED', message: 'Report card must be received' },
    ]);
    const odd = validateResponse(form, { ...complete, docs: [{ source: 'x', received: true }] }, yesNo);
    expect(odd[0]?.message).toBe('Required documents lists a document that is not on the checklist');
    const twice = [
      { source: 'report', received: true },
      { source: 'report', received: false },
    ];
    expect(validateResponse(form, { ...complete, docs: twice }, yesNo)[0]?.code).toBe('INVALID');
    const uploaded = [{ source: 'report', received: true, document: 'SYN-DOC-1', name: 'card.pdf' }];
    expect(validateResponse(form, { ...complete, docs: uploaded }, yesNo)).toEqual([]);
  });

  it('a repeating section is checked per person', () => {
    expect(validateResponse(form, { ...complete, people: [] }, yesNo)).toEqual([
      { field: 'people', code: 'REQUIRED', message: 'People needs at least 1 client' },
    ]);
    const rows = [{ person: 'SYN-P9', score: 2 }];
    expect(validateResponse(form, { ...complete, people: rows }, yesNo)).toEqual([
      { field: 'people.0.person', code: 'INVALID', message: 'Client is not an allowed value' },
      { field: 'people.0.note', code: 'REQUIRED', message: 'Note is required' },
    ]);
  });
});

describe('repeating sections (increment 203)', () => {
  it('read as a grid with a person column first', () => {
    const grid = repeatGrid(form.sections[0]!);
    expect(grid.type).toBe('grid');
    expect(grid.columns?.[0]).toMatchObject({ key: 'person', optionsFrom: 'case.persons', subject: true });
    expect(formFields(form).map((f) => f.key)).toContain('people');
  });

  it('name the response subjects and summarise in words', () => {
    const response = {
      ...complete,
      people: [
        { person: 'SYN-P1', score: 1, note: 'Ok' },
        { person: 'SYN-P2', score: null, note: null },
      ],
    };
    expect(subjectIds(form, response)).toEqual(['SYN-P1', 'SYN-P2']);
    const lines = summarise(form, response, ['people', 'items', 'docs'], (_t, k) => `L:${k}`);
    expect(lines.find((l) => l.label === 'People')?.value).toBe('L:SYN-P1 · Monitor · Ok; L:SYN-P2');
    expect(lines.find((l) => l.label === 'Item 2')?.value).toBe('Act');
    expect(lines.find((l) => l.label === 'Required documents')?.value).toBe('Received: Report card');
  });
});

describe('definition problems (increment 203)', () => {
  it('a sound stepper form has none', () => {
    expect(definitionProblems(form)).toEqual([]);
  });

  it('every step needs an icon and the approval step is last', () => {
    const [people, items, docs, approval] = form.sections;
    const bad: FormDefinition = {
      ...form,
      sections: [{ ...people!, icon: undefined }, approval!, items!, docs!],
    };
    expect(definitionProblems(bad)).toEqual([
      'Step people has no icon',
      'Approval step approval is not the last step',
    ]);
  });

  it('scales, documents and repeatable fields are checked', () => {
    const bad: FormDefinition = {
      key: 'b',
      version: 1,
      sections: [
        {
          key: 'p',
          label: 'P',
          repeat: { persons: 'x', personLabel: 'Child', addLabel: 'Add' },
          fields: [
            { key: 'g', label: 'G', type: 'grid', columns: [{ key: 'r', label: 'R', type: 'rating' }] },
          ],
        },
        { key: 'd', label: 'D', fields: [{ key: 'c', label: 'C', type: 'checklist' }] },
      ],
    };
    expect(definitionProblems(bad)).toEqual([
      'Field g (grid) cannot be in the repeating section p',
      'Rating r has no scale',
      'Checklist c lists no documents',
    ]);
  });
});

describe('progress and the rail model (increment 203)', () => {
  it('finds the section of a field, a cell, an entry and a checklist box', () => {
    expect(sectionOf(form, 'r1c')?.key).toBe('items');
    expect(sectionOf(form, 'people.0.note')?.key).toBe('people');
    expect(sectionOf(form, 'docs.report.received')?.key).toBe('docs');
    expect(sectionOf(form, 'nope')).toBeUndefined();
  });

  it('lists missing required answers with their steps', () => {
    expect(missingRequired(form, {}, yesNo)).toEqual([
      { field: 'people', section: 'people', message: 'People needs at least 1 client' },
      { field: 'r1', section: 'items', message: 'Item 1 is required' },
      { field: 'docs.report.received', section: 'docs', message: 'Report card must be received' },
      { field: 'comments', section: 'approval', message: 'Comments is required' },
    ]);
  });

  it('ticks a step when it is answered with nothing missing', () => {
    const states = stepStates(form, { r1: 0, comments: 'x', people: [] }, yesNo);
    expect(states.map((s) => [s.key, s.done, s.missing])).toEqual([
      ['people', false, 1],
      ['items', true, 0],
      ['docs', false, 1],
      ['approval', true, 0],
    ]);
    expect(states[3]).toMatchObject({ icon: 'verified_user', approval: true });
  });

  it('gives the live score and level, and no decision when the form has none', () => {
    const p = formProgress(form, { ...complete, r1: 3, r2: 2 }, yesNo);
    expect(p.scores?.totals).toEqual({ need: 5 });
    expect(p.scores?.level).toBe('high');
    expect(p.decision).toBeNull();
    expect(p.missing.map((m) => m.field)).toEqual(['r1c']);
  });
});
