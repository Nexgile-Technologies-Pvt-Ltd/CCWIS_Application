import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  type GridColumn,
  highlight,
  noWrap,
  queryRows,
  statusCounts,
  toCsv,
} from './grid-model';

interface Row {
  n: string;
  s: string;
  d: string;
}
const rows: Row[] = [
  { n: 'IR-2', s: 'Draft', d: '2026-10-02' },
  { n: 'IR-10', s: 'Screened in', d: '2026-10-01' },
  { n: 'IR-1', s: 'Draft', d: '2026-10-03' },
];
const cols: GridColumn<Row>[] = [
  { key: 'n', label: 'Report', value: (r) => r.n },
  { key: 's', label: 'Status', value: (r) => r.s },
  { key: 'd', label: 'Received', value: (r) => r.d },
];
const none = { search: '', filters: {}, status: null, sort: null };

describe('grid model (increment 82)', () => {
  it('searches, filters by column and by status', () => {
    expect(queryRows(rows, cols, { ...none, search: 'ir-1' }).map((r) => r.n)).toEqual(['IR-10', 'IR-1']);
    expect(queryRows(rows, cols, { ...none, filters: { s: 'draft' } }).length).toBe(2);
    expect(queryRows(rows, cols, { ...none, status: 'Screened in' }, (r) => r.s).map((r) => r.n)).toEqual([
      'IR-10',
    ]);
  });

  it('sorts numbers inside text naturally, both ways', () => {
    expect(queryRows(rows, cols, { ...none, sort: { key: 'n', dir: 1 } }).map((r) => r.n)).toEqual([
      'IR-1',
      'IR-2',
      'IR-10',
    ]);
    expect(queryRows(rows, cols, { ...none, sort: { key: 'd', dir: -1 } }).map((r) => r.d)[0]).toBe(
      '2026-10-03',
    );
  });

  it('counts statuses, highlights matches and quotes CSV', () => {
    expect(statusCounts(rows, (r) => r.s)).toEqual([
      { label: 'Draft', count: 2 },
      { label: 'Screened in', count: 1 },
    ]);
    expect(highlight('IR-26-001', 'ir')).toEqual([
      { text: 'IR', match: true },
      { text: '-26-001', match: false },
    ]);
    expect(toCsv([{ n: 'A, "B"', s: 'x', d: 'y' }], cols)).toBe('Report,Status,Received\r\n"A, ""B""",x,y');
  });
});

describe('unified pass (U-GRID): one-line cells and the filter count', () => {
  const col = (label: string, extra: Partial<GridColumn<Row>> = {}): GridColumn<Row> => ({
    key: label,
    label,
    value: (r) => r.n,
    ...extra,
  });
  it('keeps IDs, dates, amounts and the first column on one line; prose wraps', () => {
    expect(noWrap(col('Purpose'), 0)).toBe(true);
    expect(noWrap(col('Purpose'), 2)).toBe(false);
    expect(noWrap(col('Received'), 2)).toBe(true);
    expect(noWrap(col('Payment ID'), 3)).toBe(true);
    expect(noWrap(col('Service period end'), 3)).toBe(true);
    expect(noWrap(col('Paid', { align: 'end' }), 3)).toBe(true);
    expect(noWrap(col('Received', { nowrap: false }), 3)).toBe(false);
    expect(noWrap(col('Narrative', { nowrap: true }), 3)).toBe(true);
  });
  it('counts only filters with a value', () => {
    expect(activeFilterCount({ a: 'x', b: ' ', c: '' })).toBe(1);
    expect(activeFilterCount({})).toBe(0);
  });
});
