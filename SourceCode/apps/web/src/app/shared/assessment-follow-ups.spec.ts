import { describe, expect, it } from 'vitest';
import type { CaseFollowUp } from '../core/api/casework-assessment-types';
import { followUpTemplate, railFollowUps } from './assessment-follow-ups';

const item = (over: Partial<CaseFollowUp>): CaseFollowUp => ({
  key: 'assessment-follow-up:in-home-safety-assessment:SYN-A1',
  followUp: 'in-home-safety-assessment',
  label: 'In-home safety assessment',
  template: 'safe-c',
  dueAt: '2026-11-09T05:59:59.000Z',
  status: 'open',
  raisedBy: 'SYN-A1',
  ...over,
});
const date = (iso: string) => iso.slice(0, 10);

describe('linked follow-ups in the form rail (increment 205)', () => {
  it('lists open follow-ups with a start action when the template can be started', () => {
    const rows = railFollowUps([item({})], null, (t) => t === 'safe-c', date);
    expect(rows).toEqual([
      {
        key: item({}).key,
        label: 'In-home safety assessment',
        detail: '(due 2026-11-09)',
        done: false,
        action: 'Start the assessment',
      },
    ]);
    expect(railFollowUps([item({})], null, () => false, date)[0]!.action).toBeUndefined();
  });

  it('keeps a done follow-up only on the assessment that raised it, without an action', () => {
    const done = item({ status: 'done' });
    expect(railFollowUps([done], 'SYN-OTHER', () => true, date)).toEqual([]);
    const [row] = railFollowUps([done], 'SYN-A1', () => true, date);
    expect(row).toMatchObject({ done: true, detail: '(done, raised by this assessment)' });
    expect(row!.action).toBeUndefined();
  });

  it('finds the template a follow-up starts', () => {
    expect(followUpTemplate([item({})], item({}).key)).toBe('safe-c');
    expect(followUpTemplate([item({ template: '' })], item({}).key)).toBeNull();
    expect(followUpTemplate(undefined, 'x')).toBeNull();
  });
});
