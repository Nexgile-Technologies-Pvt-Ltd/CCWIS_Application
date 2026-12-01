import { describe, expect, it } from 'vitest';
import {
  ALERT_GUARD,
  B8_FIELDS,
  BID_GUARD,
  bodyOf,
  draftOf,
  EDUCATION_SAVED,
  missingOf,
  REPORT_CARDS,
  TEXT_FIELDS,
} from './education-draft';

/** Increment 248 (part B, B8): the Education Details wording and fields. Synthetic values only. */
describe('education details (increment 248, B8)', () => {
  it('has every B8 field in the draft and sends it in the body', () => {
    const d = draftOf(null);
    for (const [label, field] of B8_FIELDS) {
      if (field === 'daysAbsent') {
        d.daysAbsent = '3';
        continue;
      }
      expect(TEXT_FIELDS, label).toContain(field);
      d.values[field] = `SYN ${label}`;
    }
    const body = bodyOf(d);
    for (const [label, field] of B8_FIELDS)
      expect(body[field], label).toEqual(field === 'daysAbsent' ? 3 : `SYN ${label}`);
  });

  it('uses the B8 toast, guard messages and report card names', () => {
    expect(EDUCATION_SAVED).toBe('Education Details Saved Successfully');
    expect(BID_GUARD).toBe('Please Save the Education Details before Adding the Best Interest Determination');
    expect(ALERT_GUARD).toBe('Please save the education details to create an education alert');
    expect(REPORT_CARDS.map(([, l]) => l)).toEqual([
      '1st Quarter Report Card',
      '2nd Quarter Report Card',
      '3rd Quarter Report Card',
      '4th Quarter Report Card',
    ]);
  });

  it('keeps the meeting date on a best interest row and the attendance start date required', () => {
    const d = draftOf({
      bestInterest: [
        { id: 'SYN-b1', placementOn: '2026-08-20', determination: 'remain', meetingOn: '2026-08-18' },
      ],
    });
    expect(d.bestInterest[0]!.meetingOn).toBe('2026-08-18');
    expect((bodyOf(d)['bestInterest'] as Record<string, unknown>[])[0]).toMatchObject({
      id: 'SYN-b1',
      meetingOn: '2026-08-18',
    });
    expect(missingOf(d)).toContain('Attendance start date');
  });
});
