import { describe, expect, it } from 'vitest';
import {
  adminAlerts,
  adminTiles,
  healthSlices,
  interfaceAlerts,
  interfaceRecent,
  packageAlerts,
  packageSlices,
  packageTiles,
} from './admin-look';
import type { ChangePackage } from './change-packages/change-packages.api';
import type { AdapterRow } from './interfaces/interfaces.api';
import type { StaffMember } from './org-units/org-units.api';

/** Increment 260: the administration figures, from the lists the pages load. Synthetic data. */
const pkg = (id: string, status: ChangePackage['status']): ChangePackage => ({
  id,
  version: 1,
  title: `SYN package ${id}`,
  status,
  createdBy: 'syn-user-0001',
  submittedBy: null,
  approvedBy: null,
  approvalNote: null,
  versions: [],
  availableActions: [],
});
const adapter = (id: string, health: AdapterRow['health'], failed: number, last: string | null): AdapterRow =>
  ({
    id,
    name: `SYN interface ${id}`,
    health,
    counts: { pending: 0, retrying: 1, deadLettered: failed, delivered: 3 },
    lastActivityAt: last,
  }) as AdapterRow;
const staff = (id: string, unit: string | null): StaffMember => ({
  id,
  displayName: `SYN ${id}`,
  homeUnitId: unit,
  roles: [],
});

const PACKAGES = [pkg('p1', 'submitted'), pkg('p2', 'promoted'), pkg('p3', 'returned')];
const ADAPTERS = [
  adapter('a1', 'Healthy', 0, '2026-11-04T10:00:00Z'),
  adapter('a2', 'Failed', 2, '2026-11-05T09:00:00Z'),
  adapter('a3', 'Disabled', 0, null),
];
const STAFF = [staff('s1', 'syn-unit-1'), staff('s2', null)];

describe('administration home (increment 260)', () => {
  it('draws tiles only for the lists the user may read and that loaded', () => {
    expect(adminTiles({ packages: null, staff: null, adapters: null })).toEqual([]);
    const tiles = adminTiles({ packages: PACKAGES, staff: STAFF, adapters: ADAPTERS });
    expect(tiles.map((t) => [t.key, t.value])).toEqual([
      ['pkg', 1],
      ['staff', 1],
      ['ifc', 1],
      ['msg', 2],
    ]);
  });

  it('alerts with a link to the page to act on', () => {
    const alerts = adminAlerts({ packages: PACKAGES, staff: STAFF, adapters: ADAPTERS });
    expect(alerts.map((a) => [a.key, a.link])).toEqual([
      ['pkg', ['/app/admin/change-packages', 'p1']],
      ['ifc', '/app/admin/interfaces'],
      ['staff', '/app/admin/org-units'],
    ]);
    expect(adminAlerts({ packages: [], staff: [], adapters: [] })).toEqual([]);
  });

  it('lists the interfaces that ran last', () => {
    expect(interfaceRecent(ADAPTERS).map((r) => r.key)).toEqual(['a2', 'a1']);
  });
});

describe('change packages and interfaces pages (increment 260)', () => {
  it('counts packages and alerts on those waiting or returned', () => {
    expect(packageTiles(PACKAGES).map((t) => [t.key, t.value])).toEqual([
      ['all', 3],
      ['draft', 0],
      ['wait', 1],
      ['ret', 1],
      ['live', 1],
    ]);
    expect(packageAlerts(PACKAGES).map((a) => a.key)).toEqual(['submitted', 'returned']);
    expect(packageSlices(PACKAGES).map((s) => [s.label, s.tone])).toEqual([
      ['Live', 'success'],
      ['Returned to author', 'warning'],
      ['Waiting for approval', 'info'],
    ]);
  });

  it('slices interfaces by health and alerts on the failed one', () => {
    expect(healthSlices(ADAPTERS).map((s) => [s.key, s.tone])).toEqual([
      ['Disabled', 'neutral'],
      ['Failed', 'error'],
      ['Healthy', 'success'],
    ]);
    expect(interfaceAlerts(ADAPTERS).map((a) => [a.title, a.detail])).toEqual([
      ['SYN interface a2: failed', '2 messages failed, 1 retrying.'],
    ]);
  });
});
