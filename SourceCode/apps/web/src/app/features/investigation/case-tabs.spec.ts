import { describe, expect, it } from 'vitest';
import type { CaseView } from '../../core/api/cps-types';
import { headPersonId, responseText, workerResponsibility } from './case-tabs';

/** Demo validation 2026-11-06 (video 1 B27, B30, A1.213, A1.214): the CPS case banner helpers. */
const view = (over: Record<string, unknown>): CaseView =>
  ({
    status: 'in-progress',
    timers: [],
    worker: { id: 'u-worker', name: 'SYN Case Worker' },
    participants: [{ personId: 'p-1', person: { personNumberSeq: 4711 } }],
    assignments: [
      { userId: 'u-worker', responsibility: 'child', endedAt: '2026-11-01T10:00:00Z' },
      { userId: 'u-worker', responsibility: 'family', endedAt: null },
    ],
    intakeSummary: { headOfHouseholdPersonId: 'p-1' },
    ...over,
  }) as unknown as CaseView;
const due = (key: string) => `due:${key}`;

describe('CPS case banner (video 1)', () => {
  it('names the first face-to-face date and time once the response is met (B30)', () => {
    const text = responseText(view({ responseMetAt: '2026-11-03T16:33:00Z' }), due);
    expect(text).toMatch(/^Met \w{3} \d{1,2}, /);
    expect(responseText(view({}), due)).toBe('Met');
  });

  it('keeps counting while the face-to-face timer is open, and says Not started before acceptance', () => {
    expect(responseText(view({ timers: [{ key: 'face-to-face' }] }), due)).toBe('due:face-to-face');
    expect(responseText(view({ status: 'assigned' }), due)).toBe('Not started');
  });

  it('shows the worker’s current responsibility and the head of household Person ID (A1.213, A1.214)', () => {
    expect(workerResponsibility(view({}))).toBe('family');
    expect(headPersonId(view({}))).toBe('4711');
    expect(headPersonId(view({ intakeSummary: null }))).toBe('—');
    expect(workerResponsibility(null)).toBe('');
  });
});
