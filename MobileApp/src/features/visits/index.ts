import type { StoredCase } from '@/core/db/repos/briefcase';
import { routes } from '../routes';
import type { CaseAction, FeatureModule } from '../types';

/**
 * "Record a visit" on the case summary (MOB-VIS-01). Not offered on a case CCWIS has taken off
 * this worker (MOB-BRF-05): the device only keeps it until its unsent work has gone.
 */
export function visitCaseActions(c: StoredCase): readonly CaseAction[] {
  if (c.removalPending) return [];
  return [{ key: 'visits.record', label: 'Record a visit', icon: 'clipboard-text-outline', href: routes.newVisit(c.kind, c.id), order: 10 }];
}

/** Feature module: visits. Migration ids use the prefix "visit-". */
export const visitsFeature: FeatureModule = {
  id: 'visits',
  migrations: [],
  registerHandlers() {},
  caseActions: visitCaseActions,
};
