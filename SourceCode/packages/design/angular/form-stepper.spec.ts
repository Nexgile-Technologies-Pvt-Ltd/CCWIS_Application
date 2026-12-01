import { type FormDefinition, formProgress, type GridRow } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import { errorText, railModel, stepItems, stepStatus, uploadRequest, withDocument } from './form-stepper';

// Increment 203: the pure parts of the renderer's stepper mode and form rail (synthetic form).
const form: FormDefinition = {
  key: 'syn.rail',
  version: 1,
  stepper: true,
  sections: [
    {
      key: 'people',
      label: 'People',
      icon: 'people',
      required: true,
      repeat: { persons: 'case.persons', personLabel: 'Client', addLabel: 'Add another client' },
      fields: [{ key: 'phone', label: 'Phone', type: 'phone', required: true }],
    },
    {
      key: 'main',
      label: 'Main',
      icon: 'list',
      fields: [
        {
          key: 'plan',
          label: 'Plan',
          type: 'grid',
          columns: [{ key: 'step', label: 'Step', type: 'text', required: true }],
        },
        {
          key: 'docs',
          label: 'Documents',
          type: 'checklist',
          documents: [{ key: 'id', label: 'Photo ID', required: true }],
        },
        {
          key: 'choice',
          label: 'Outcome',
          type: 'decision',
          codeTable: 'syn.outcome',
          decision: { table: 't', output: 'o', manual: ['b'] },
        },
      ],
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: 'verified_user',
      approval: true,
      fields: [{ key: 'note', label: 'Note', type: 'text', required: true }],
    },
  ],
};
const label = (t: string, k: string) => `${t}:${k}`;

describe('error wording (increment 203)', () => {
  it('names a grid row as before, a per-person entry and a checklist document', () => {
    const e = (field: string) => errorText(form, { field, code: 'REQUIRED', message: 'X is required' });
    expect(e('plan.0.step')).toBe('Plan, row 1, Step: X is required');
    expect(e('people.1.phone')).toBe('People, Client 2, Phone: X is required');
    expect(e('docs.id.received')).toBe('Documents: X is required');
    expect(e('note')).toBe('X is required');
  });
});

describe('step list, status line and rail (increment 203)', () => {
  const progress = formProgress(form, { people: [{ person: 'SYN-P1' }], choice: 'b' }, () => ['SYN-P1', 'b']);

  it('gives each step its icon and, after a submit, what it is missing', () => {
    expect(stepItems(progress, false)).toEqual([
      { key: 'people', label: 'People', icon: 'people' },
      { key: 'main', label: 'Main', icon: 'list' },
      { key: 'approval', label: 'Approval', icon: 'verified_user' },
    ]);
    expect(stepItems(progress, true).map((s) => s.hint)).toEqual([
      '1 required answer missing',
      '1 required answer missing',
      '1 required answer missing',
    ]);
    expect(stepStatus(progress, 1)).toBe('Step 2 of 3. 3 required answers missing.');
  });

  it('builds the rail: the decision in words, missing items by step', () => {
    const rail = railModel(form, progress, label);
    expect(rail.score).toBeNull();
    expect(rail.decision).toEqual({ label: 'Outcome', value: 'syn.outcome:b' });
    expect(rail.missing).toEqual([
      { field: 'people.0.phone', text: 'People, Client 1, Phone: Phone is required', step: 'People' },
      { field: 'docs.id.received', text: 'Documents: Photo ID must be received', step: 'Main' },
      { field: 'note', text: 'Note is required', step: 'Approval' },
    ]);
    expect([rail.stepsDone, rail.stepsTotal]).toEqual([0, 3]);
  });
});

describe('checklist rows (increment 203)', () => {
  it('ticks a document, adding its row when it has none', () => {
    const rows: GridRow[] = [{ source: 'a', received: false }];
    expect(withDocument(rows, 'a', { received: true })).toEqual([{ source: 'a', received: true }]);
    expect(withDocument(rows, 'b', { received: true })).toEqual([
      { source: 'a', received: false },
      { source: 'b', received: true },
    ]);
  });

  it('an upload request attaches the stored file and ticks it received', () => {
    let saved: GridRow[] = [];
    const request = uploadRequest(
      'docs',
      { key: 'id', label: 'Photo ID' },
      () => saved,
      (r) => (saved = r),
    );
    request.attach('SYN-DOC-1', 'id.pdf');
    expect(saved).toEqual([{ source: 'id', received: true, document: 'SYN-DOC-1', name: 'id.pdf' }]);
  });
});
