import type {
  CaseRow,
  CcwisApi,
  IveRow,
  PaymentRunRow,
  RetentionRow,
  ValidationRow,
  WorkerLoad,
} from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import type { Can, HomeRole } from './role-profile';

/** The fields of a QA review the Workspace reads (`GET /reporting/qa/reviews/mine`). */
export interface QaReviewLite {
  readonly id: string;
  readonly cycleName: string;
  readonly caseNumber: string;
  readonly status: string;
  readonly assignedAt: string | null;
  readonly submittedAt: string | null;
}

/** The fields of an ICPC request the Workspace reads (`GET /icpc/requests`). */
export interface IcpcLite {
  readonly id: string;
  readonly requestNumber: string;
  readonly receivingState: string;
  readonly status: string;
  readonly sentAt: string | null;
}

/**
 * Increment 252: the role's own lists, read from the endpoints the role's pages already use and
 * only with the permission those pages check. `null` means not read (no permission) or failed:
 * its tiles, alerts and items are then not drawn (a failure is never zero).
 */
export interface RoleExtras {
  readonly workers: readonly WorkerLoad[] | null;
  readonly iveMine: readonly IveRow[] | null;
  readonly iveUnassigned: readonly IveRow[] | null;
  readonly runs: readonly PaymentRunRow[] | null;
  readonly validations: readonly ValidationRow[] | null;
  readonly qaMine: readonly QaReviewLite[] | null;
  readonly icpc: readonly IcpcLite[] | null;
  readonly appeals: readonly CaseRow[] | null;
  readonly retention: readonly RetentionRow[] | null;
}

export const NO_EXTRAS: RoleExtras = {
  workers: null,
  iveMine: null,
  iveUnassigned: null,
  runs: null,
  validations: null,
  qaMine: null,
  icpc: null,
  appeals: null,
  retention: null,
};

const orNull = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
const skip = Promise.resolve(null);

/** Reads the lists the role's Workspace shows; each one is independent (one failing hides only its own). */
export async function loadRoleExtras(api: CcwisApi, can: Can, role: HomeRole): Promise<RoleExtras> {
  const ive = role === 'ive';
  const iveSup = ive && can('eligibility.ive.assign', 'use');
  const finance = role === 'finance';
  const appeal = role === 'appeal';
  const [workers, iveMine, iveUnassigned, runs, validations, qaMine, icpc, appeals, retention] =
    await Promise.all([
      can('workflow.workload.read', 'read') ? orNull(api.workload().then((v) => v.workers)) : skip,
      ive && !iveSup ? orNull(api.iveList('mine')) : skip,
      iveSup ? orNull(api.iveList('to-be-assigned')) : skip,
      finance ? orNull(api.paymentRuns()) : skip,
      finance && can('finance.validation.read', 'read')
        ? orNull(api.validations(agencyToday().slice(0, 7), 'all'))
        : skip,
      role === 'qa' ? orNull(api.reportingGet<QaReviewLite[]>('qa/reviews/mine')) : skip,
      role === 'state' && can('icpc.request.read', 'read')
        ? orNull(api.icpcGet<IcpcLite[]>('requests'))
        : skip,
      appeal ? orNull(api.cases('appeals')) : skip,
      appeal ? orNull(api.expungementReview()) : skip,
    ]);
  return { workers, iveMine, iveUnassigned, runs, validations, qaMine, icpc, appeals, retention };
}
