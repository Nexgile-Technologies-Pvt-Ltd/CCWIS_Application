import { describe, expect, it } from 'vitest';
import { ASSESSMENT_STATUS, isEditable, statusLabel } from './assessment-lifecycle';

/** Demo validation, video 9 (A-7): one status vocabulary on the grids and in the record's History. */
describe('assessment status labels', () => {
  it('labels every lifecycle status, the History event "drafted" included', () => {
    expect(
      ['draft', 'drafted', 'submitted', 'approved', 'returned', 'completed'].map((s) => statusLabel(s)),
    ).toEqual(['Draft', 'Draft', 'Review', 'Approved', 'Rejected', 'Completed']);
    expect(statusLabel(null)).toBe('—');
    expect(statusLabel(undefined)).toBe('—');
  });

  it('prefers a configured label and keeps an unknown code as it is', () => {
    expect(statusLabel('submitted', (k) => (k === 'submitted' ? 'With the supervisor' : k))).toBe(
      'With the supervisor',
    );
    expect(statusLabel('submitted', (k) => k)).toBe(ASSESSMENT_STATUS['submitted']);
    expect(statusLabel('archived')).toBe('archived');
  });

  it('only a draft or a rejected instance is edited in place', () => {
    expect(['draft', 'returned'].every(isEditable)).toBe(true);
    expect(['submitted', 'approved', 'completed'].some(isEditable)).toBe(false);
  });
});
