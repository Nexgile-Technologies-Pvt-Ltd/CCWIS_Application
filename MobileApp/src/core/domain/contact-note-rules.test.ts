import { emptyDraft, validateDraft, missingRequired, textToRichNote, richNoteToText, toRequestBody, mayMeetFaceToFace, type ContactDraft } from './contact-note-rules';
import { CONTACT_REQUIRED_FIELDS } from '../../../../SourceCode/packages/model/src/defaults/contacts';
import { evaluate } from '../shared';

const ALL = ['purposes', 'type', 'location', 'end-time', 'participants', 'direction', 'outcome', 'subjects', 'notes'];
const child = '01936f5e-7d10-7aa0-b1c2-d3e4f5a6b7c8';
const mother = '01936f5e-7d10-7aa0-b1c2-d3e4f5a6b7c9';
const now = Date.parse('2026-12-01T15:00:00-06:00');

function full(): ContactDraft {
  return {
    ...emptyDraft(),
    type: 'home-visit',
    purposes: ['caseworker-visit'],
    occurredAt: '2026-12-01T14:05:00-06:00',
    endedAt: '2026-12-01T14:50:00-06:00',
    locationCode: 'family-home',
    direction: 'initiated',
    completed: true,
    participantPersonIds: [child, mother],
    subjectPersonIds: [child],
    notes: textToRichNote('Saw the child at home.\n\n- Room clean\n- Food in the fridge'),
  };
}
const ctx = (kind: 'cps' | 'service' = 'service') => ({ kind, required: ALL, now, memberIds: new Set([child, mother]) });

describe('MOB-VIS-02 required fields offline, with the server messages', () => {
  it('the default required list is the one CCWIS ships (contacts.required-fields)', () => {
    for (const f of ALL) expect(evaluate(CONTACT_REQUIRED_FIELDS, { field: f }).outputs[0]?.required).toBe(true);
  });

  it('names every empty required field with the CCWIS message', () => {
    const errs = missingRequired(emptyDraft(), ALL);
    expect(errs.map((e) => e.field)).toEqual([
      'purposes', 'type', 'locationCode', 'endedAt', 'participantPersonIds', 'direction', 'completed', 'subjectPersonIds', 'notes',
    ]);
    expect(errs.find((e) => e.field === 'endedAt')?.message).toBe('Enter the end time.');
    expect(errs.find((e) => e.field === 'purposes')?.message).toBe('Choose the contact purpose.');
  });

  it('applies only the agency list it receives', () => {
    expect(missingRequired(emptyDraft(), ['type'])).toHaveLength(1);
  });

  it('a complete note has no problems on either case type', () => {
    expect(validateDraft(full(), ctx('service'))).toEqual([]);
    expect(validateDraft(full(), ctx('cps'))).toEqual([]);
  });
});

describe('MOB-VIS-04 visit times', () => {
  it('refuses a service-case time in the future', () => {
    const d = { ...full(), occurredAt: '2026-12-01T15:01:00-06:00', endedAt: null };
    expect(validateDraft(d, { ...ctx('service'), required: [] })).toEqual([
      { field: 'occurredAt', code: 'IN_FUTURE', message: 'A contact cannot be recorded before it happens.' },
    ]);
  });

  it('allows a CPS contact up to five minutes ahead, as CCWIS does', () => {
    const d = { ...full(), occurredAt: '2026-12-01T15:04:00-06:00', endedAt: null };
    expect(validateDraft(d, { ...ctx('cps'), required: [] })).toEqual([]);
    const late = { ...d, occurredAt: '2026-12-01T15:06:00-06:00' };
    expect(validateDraft(late, { ...ctx('cps'), required: [] })[0]?.message).toBe('The contact cannot be in the future.');
  });

  it('refuses an end before the start, and a CPS contact before the report', () => {
    const d = { ...full(), endedAt: '2026-12-01T13:00:00-06:00' };
    expect(validateDraft(d, ctx())[0]).toEqual({ field: 'endedAt', code: 'BEFORE_START', message: 'The end time cannot be before the start time.' });
    const cps = { ...ctx('cps'), reportReceivedAt: '2026-12-01T14:30:00-06:00' };
    expect(validateDraft(full(), cps).map((e) => e.code)).toEqual(['BEFORE_REPORT']);
  });
});

describe('MOB-VIS-06 people come from the case', () => {
  it('refuses someone not on the case', () => {
    const d = { ...full(), subjectPersonIds: ['01936f5e-0000-7000-8000-000000000000'] };
    expect(validateDraft(d, ctx('service'))[0]?.code).toBe('NOT_A_MEMBER');
  });
});

describe('MOB-VIS-01 request bodies by case type', () => {
  it('sends inResidence only on a service case', () => {
    const d = { ...full(), inResidence: true };
    expect(toRequestBody('service', d).inResidence).toBe(true);
    expect('inResidence' in toRequestBody('cps', d)).toBe(false);
  });

  it('derives the narrative from the rich note and keeps lists', () => {
    const body = toRequestBody('cps', full());
    expect(body.narrative).toBe('Saw the child at home.\n- Room clean\n- Food in the fridge');
    expect(richNoteToText(full().notes)).toBe(body.narrative);
  });

  it('an attempted visit is a valid note (completed false)', () => {
    expect(validateDraft({ ...full(), completed: false }, ctx())).toEqual([]);
  });

  it('MOB-SYNC-06 a completed CPS face-to-face note may meet the response timer', () => {
    expect(mayMeetFaceToFace('cps', full())).toBe(true);
    expect(mayMeetFaceToFace('cps', { type: 'phone', completed: true })).toBe(false);
    expect(mayMeetFaceToFace('service', full())).toBe(false);
  });
});
