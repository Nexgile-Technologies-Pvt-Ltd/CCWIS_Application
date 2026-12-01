import {
  type DrillRow,
  fromCases,
  fromIcpc,
  fromIve,
  fromQa,
  fromRuns,
  fromValidations,
  fromWorkers,
  type RoleKpiKey,
} from './kpi-drill';
import { statusWords } from './role-rail';
import {
  exceptions,
  icpcToReview,
  iveOpen,
  openAppeals,
  overStandard,
  qaOpen,
  type RoleData,
  runsTo,
} from './role-tiles';

/** Increment 252: the records behind a role tile, the same rows its count was made of. */
export function roleDrillRows(key: RoleKpiKey, d: RoleData): DrillRow[] {
  const x = d.extras;
  switch (key) {
    case 'team':
      return fromWorkers(overStandard(x.workers ?? []));
    case 'ive-mine':
      return fromIve(iveOpen(x.iveMine ?? []), statusWords);
    case 'ive-unassigned':
      return fromIve(x.iveUnassigned ?? [], statusWords);
    case 'runs-approve':
      return fromRuns(runsTo(x.runs ?? [], 'submitted'), statusWords);
    case 'exceptions':
      return fromValidations(exceptions(x.validations ?? []));
    case 'qa-mine':
      return fromQa(qaOpen(x.qaMine ?? []), statusWords);
    case 'icpc-review':
      return fromIcpc(icpcToReview(x.icpc ?? []), statusWords);
    case 'appeals':
      return fromCases(openAppeals(x.appeals ?? []));
  }
}
