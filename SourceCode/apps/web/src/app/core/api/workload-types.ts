/** Increment 165: the supervisor workload view (GET /work/workload and /work/workload/:userId). */
export type StandardStatus = 'no-standard' | 'within' | 'near' | 'over';
export type WorkloadMove = 'assign-investigation' | 'reassign-investigation' | 'reassign-service' | null;

export interface WorkerLoad {
  readonly userId: string;
  readonly displayName: string;
  readonly roles: readonly string[];
  readonly unit: string | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly bySubKind: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly openItems: number;
  readonly overdue: number;
  readonly dueSoon: number;
  readonly pendingApprovals: number;
  readonly score: number;
  readonly standard: number | null;
  readonly percentOfStandard: number | null;
  readonly status: StandardStatus;
  readonly statusLabel: string;
}

export interface TeamWorkload {
  readonly unitId: string | null;
  readonly units: readonly { id: string; name: string; level: string }[];
  readonly dueSoonDays: number;
  readonly workers: readonly WorkerLoad[];
}

export interface WorkloadItemRow {
  readonly kind: string;
  readonly subKind: string | null;
  readonly recordId: string;
  readonly number: string;
  readonly status: string;
  readonly openedAt: string | null;
  readonly link: string;
  readonly move: WorkloadMove;
  readonly weight: number;
  readonly nextDueAt: string | null;
  readonly overdue: number;
  readonly dueSoon: number;
}

export interface WorkloadDueRow {
  readonly id: string;
  readonly label: string;
  readonly dueAt: string;
  readonly state: 'overdue' | 'due-soon' | 'later';
  readonly recordId: string;
  readonly number: string | null;
  readonly link: string;
}

export interface WorkerWorkload {
  readonly worker: WorkerLoad;
  readonly dueSoonDays: number;
  readonly items: readonly WorkloadItemRow[];
  readonly due: readonly WorkloadDueRow[];
}
