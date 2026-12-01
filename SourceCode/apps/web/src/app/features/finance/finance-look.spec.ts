import { describe, expect, it } from 'vitest';
import { checkStatusTiles, purchaseTiles, rateTiles, receivableTiles } from './finance-list-tiles';
import { alertWhen, count, recentOf, slicesBy, tileSlices } from './finance-look';

/** Increment 259 (look kit rollout): the finance lists' tiles, donut, alerts and recent items. */
describe('finance look (increment 259)', () => {
  it('check status tiles: one per code, then "No check status" for none or an unknown code', () => {
    const tiles = checkStatusTiles<{ checkStatus: string | null }>([
      { key: 'interfaced', label: 'Interfaced' },
      { key: 'returned', label: 'Returned' },
    ]);
    expect(tiles.map((t) => t.label)).toEqual(['Interfaced', 'Returned', 'No check status']);
    const rows = [{ checkStatus: 'interfaced' }, { checkStatus: null }, { checkStatus: 'retired-code' }];
    expect(tileSlices(rows, tiles)).toEqual([
      { key: 'interfaced', label: 'Interfaced', count: 1, tone: 'info' },
      { key: 'none', label: 'No check status', count: 2, tone: 'neutral' },
    ]);
    expect(tiles[1]!.tone).toBe('warning');
  });

  it('purchase tiles put each authorization in exactly one tile', () => {
    const rows = [
      { remainingCents: 100, payments: [{ status: 'submitted' }] },
      { remainingCents: 0, payments: [{ status: 'paid' }] },
      { remainingCents: 50, payments: [{ status: 'paid' }] },
      { remainingCents: 50, payments: [] },
    ];
    const tiles = purchaseTiles<(typeof rows)[number]>();
    expect(tiles.map((t) => rows.filter(t.match).length)).toEqual([1, 1, 1, 1]);
  });

  it('receivable tiles use the page labels; submitted and pending count together', () => {
    const tiles = receivableTiles<{ status: string }>((s) => `L:${s}`);
    const rows = [{ status: 'submitted' }, { status: 'pending' }, { status: 'open' }];
    expect(tiles.find((t) => t.key === 'submitted')!.label).toBe('For approval');
    expect(tiles.find((t) => t.key === 'open')!.label).toBe('L:open');
    expect(tileSlices(rows, tiles).map((s) => [s.key, s.count])).toEqual([
      ['open', 1],
      ['submitted', 2],
    ]);
  });

  it('rate tiles count in effect, starting later and ended', () => {
    const rows = [{ status: 'active' }, { status: 'active' }, { status: 'expired' }];
    expect(tileSlices(rows, rateTiles<{ status: string }>()).map((s) => s.count)).toEqual([2, 1]);
  });

  it('slices by a label, largest first, with a tone per slice', () => {
    const rows = [{ t: 'Vendor' }, { t: 'Maintenance' }, { t: 'Maintenance' }];
    expect(
      slicesBy(
        rows,
        (r) => r.t,
        (r) => (r.t === 'Vendor' ? 'warning' : 'info'),
      ),
    ).toEqual([
      { key: 'Maintenance', label: 'Maintenance', count: 2, tone: 'info' },
      { key: 'Vendor', label: 'Vendor', count: 1, tone: 'warning' },
    ]);
  });

  it('an alert only when something needs action', () => {
    expect(alertWhen(0, 'k', 'T', () => 'never')).toEqual([]);
    expect(alertWhen(2, 'k', 'T', (n) => `${count(n, 'run')} back`, { link: '/x' })).toEqual([
      { key: 'k', title: 'T', detail: '2 runs back', link: '/x' },
    ]);
    expect(count(1, 'youth', 'youth')).toBe('1 youth');
  });

  it('recent items: newest first, undated rows left out, at most three', () => {
    const rows = [
      { id: 'a', at: '2026-10-01' },
      { id: 'b', at: null },
      { id: 'c', at: '2026-11-01' },
      { id: 'd', at: '2026-09-01' },
      { id: 'e', at: '2026-10-15' },
    ];
    const items = recentOf(rows, { key: (r) => r.id, title: (r) => r.id, at: (r) => r.at, detail: () => '' });
    expect(items.map((i) => i.key)).toEqual(['c', 'e', 'a']);
    expect(items[0]).not.toHaveProperty('link');
  });
});
