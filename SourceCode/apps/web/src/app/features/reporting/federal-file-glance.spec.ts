import { describe, expect, it } from 'vitest';
import { fileAlerts, fileFigures, fileTimers } from './federal-file-glance';
import { tally } from '../../shared/list-glance';

describe('tally (increment 196)', () => {
  const rows = [{ s: 'open' }, { s: 'open' }, { s: 'closed' }];
  it('counts the total and each figure, neutral when none match', () => {
    const items = tally(rows, { label: 'All', icon: 'list' }, [
      { key: 'open', label: 'Open', icon: 'x', tone: 'warning', when: (r) => r.s === 'open' },
      { key: 'gone', label: 'Gone', icon: 'x', tone: 'error', when: (r) => r.s === 'gone' },
    ]);
    expect(items.map((i) => [i.key, i.value, i.tone])).toEqual([
      ['total', 3, 'neutral'],
      ['open', 2, 'warning'],
      ['gone', 0, 'neutral'],
    ]);
  });
});

describe('federal file rail (increment 196)', () => {
  const file = {
    status: 'generated',
    meetsStandard: false,
    decisionNote: null,
    dueOn: '2026-11-14',
    elementSummary: [
      { withinThreshold: false, applicable: 3 },
      { withinThreshold: true, applicable: 2 },
      { withinThreshold: false, applicable: 0 },
    ],
  };
  it('counts only applicable elements over the threshold', () => {
    const [over] = fileFigures(file, 2, { quality: 'q', records: 'r' });
    expect(over).toMatchObject({ key: 'q', value: 1, hint: 'of 2 applicable', tone: 'error' });
  });
  it('flags a file below the standard and shows its due date until approved', () => {
    expect(fileAlerts(file).map((a) => a.key)).toEqual(['std']);
    expect(fileTimers(file)).toHaveLength(1);
    expect(fileTimers({ ...file, status: 'approved' })).toBeNull();
  });
});
