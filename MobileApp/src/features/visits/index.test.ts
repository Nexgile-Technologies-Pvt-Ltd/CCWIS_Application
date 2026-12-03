import type { StoredCase } from '@/core/db/repos/briefcase';
import { caseActions } from '../registry';
import { visitCaseActions } from './index';

const stored = (removalPending: string | null): StoredCase =>
  ({ kind: 'cps', id: 'case-1', version: 1, refreshedAt: '', expiresAt: '', addedByWorker: false, removalPending, data: {} }) as unknown as StoredCase;

describe('visits on the case summary (MOB-VIS-01)', () => {
  it('MOB-VIS-01 offers "Record a visit", which opens a new note on the case', () => {
    expect(visitCaseActions(stored(null))).toEqual([
      { key: 'visits.record', label: 'Record a visit', icon: 'clipboard-text-outline', href: '/visits/new?kind=cps&caseId=case-1', order: 10 },
    ]);
    expect(caseActions(stored(null)).map((a) => a.key)).toContain('visits.record');
  });

  it('MOB-BRF-05 does not offer it on a case CCWIS has taken off this worker', () => {
    expect(visitCaseActions(stored('reassigned'))).toEqual([]);
  });
});
