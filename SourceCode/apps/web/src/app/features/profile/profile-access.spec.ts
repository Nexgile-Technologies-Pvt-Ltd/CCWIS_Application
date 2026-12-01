import { describe, expect, it } from 'vitest';
import { groupAccess } from './profile-access';

describe('groupAccess (increment 198)', () => {
  it('one row per function, view or view and work, in navigation order', () => {
    const areas = groupAccess({
      'finance.pa.read': 'read',
      'intake.report.use': 'use',
      'intake.report.read': 'read',
      'casework.case.read': 'read',
      'casework.case.approve': 'use',
      'casework.case.assign': 'use',
      'workflow.queue.read': 'none',
      'platform.session.read': 'read',
    });
    expect(areas.map((a) => a.area)).toEqual(['Intake', 'Service cases', 'Payments and finance']);
    expect(areas[0]!.items).toEqual([
      { key: 'intake.report', label: 'Report', level: 'View and work', also: [] },
    ]);
    expect(areas[1]!.items[0]).toEqual({
      key: 'casework.case',
      label: 'Case',
      level: 'View and work',
      also: ['approve', 'assign'],
    });
    expect(areas[2]!.items[0]).toMatchObject({ label: 'Purchase authorization', level: 'View' });
  });

  it('keeps an unknown module as its own area', () => {
    expect(groupAccess({ 'licensing.home.read': 'read' })).toEqual([
      { area: 'Licensing', items: [{ key: 'licensing.home', label: 'Home', level: 'View', also: [] }] },
    ]);
  });
});
