import { evaluate, ValidationError, validateResponse, type DecisionTable, type FormDefinition } from './index';

// The default `contacts.required-fields` table, as CCWIS ships it
// (SourceCode/packages/model/src/defaults/contacts.ts).
import { CONTACT_REQUIRED_FIELDS } from '../../../../SourceCode/packages/model/src/defaults/contacts';

describe('CCWIS shared packages run inside the app (Project Documentation §6.3)', () => {
  it('evaluates CCWIS decision table contacts.required-fields with @ccwis/engine-rules', () => {
    const table: DecisionTable = CONTACT_REQUIRED_FIELDS;
    expect(evaluate(table, { field: 'end-time' }).outputs[0]).toEqual({ required: true });
    expect(evaluate(table, { field: 'travel' }).outputs[0]).toEqual({ required: false });
  });

  it('builds a @ccwis/contracts ValidationError with details', () => {
    const e = new ValidationError('Fill in the required fields of the note.', [
      { field: 'endedAt', code: 'REQUIRED', message: 'Enter the end time.' },
    ]);
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.category).toBe('validation');
    expect(e.details[0]?.field).toBe('endedAt');
  });

  it('validates a form response with @ccwis/engine-forms (MOB-FORM-01)', () => {
    const def: FormDefinition = {
      key: 'demo',
      version: 1,
      sections: [{ key: 's', label: 'S', fields: [{ key: 'q', label: 'Question', type: 'text', required: true }] }],
    };
    expect(validateResponse(def, {})).toEqual([{ field: 'q', code: 'REQUIRED', message: 'Question is required' }]);
    expect(validateResponse(def, { q: 'yes' })).toEqual([]);
  });
});
