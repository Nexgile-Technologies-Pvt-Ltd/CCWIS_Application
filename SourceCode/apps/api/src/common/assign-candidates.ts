import { ValidationError } from '@ccwis/contracts';
import type { ActorContext, Tx } from '../infrastructure/unit-of-work.js';
import type { UserDirectory, UserRef } from '../modules/authz/authz.api.js';
import type { OrgUnitReader } from '../modules/platform/platform.api.js';
import type { CaseAssignments } from '../modules/workflow/workflow.api.js';
import { assignableIn } from './access-scope.js';

/** One row of the CJAMS Assign Case grid (increment 145; v1 f0072, v3 f0060). */
export interface AssignCandidate {
  readonly id: string;
  readonly displayName: string;
  /** TYPE OF WORKER: the user's role names. */
  readonly workerType: string;
  /** UNIT: the user's home unit (increment 133). */
  readonly unit: string | null;
  readonly homeUnitId: string | null;
  /** CASE LOAD: cases with an open assignment; TOTAL CASES: every case ever assigned. */
  readonly caseLoad: number;
  readonly totalCases: number;
  /** AVAILABILITY: the product has no availability model; an active user is available (open question). */
  readonly available: boolean;
  /** ZIP CODE: the product holds no work zip code for staff (open question); CJAMS shows N/A. */
  readonly zipCode: string | null;
}

export interface AssignOptions {
  readonly units: { id: string; name: string }[];
  /** The approver's home unit when it is offered (the "Filter By UNIT" default), else null (all). */
  readonly defaultUnitId: string | null;
  readonly workers: AssignCandidate[];
  readonly supervisors: AssignCandidate[];
}

/**
 * The people the Assign Case dialog offers (increment 145): workers and supervisors in the
 * assigner's scope for `assignKey` (increment 138), with their unit, role names and case loads (from
 * the dated case assignments of increment 120, every case type). A supervisor is listed once, on the
 * Supervisors tab; the assigner is not offered (ASSIGN LATER keeps the case with them).
 */
export async function assignOptions(
  tx: Tx,
  deps: { users: UserDirectory; assignments: CaseAssignments; units: OrgUnitReader },
  actor: ActorContext,
  keys: { assign: string; worker: string; supervisor: string },
): Promise<AssignOptions> {
  const scoped = (list: UserRef[]) =>
    assignableIn(actor, keys.assign, list).filter((u) => u.id !== actor.userId);
  const supervisors = scoped(await deps.users.withCapability(tx, keys.supervisor));
  const isSupervisor = new Set(supervisors.map((s) => s.id));
  const workers = scoped(await deps.users.withCapability(tx, keys.worker)).filter(
    (w) => !isSupervisor.has(w.id),
  );
  const loads = await deps.assignments.loads(
    tx,
    [...workers, ...supervisors].map((u) => u.id),
  );
  const row = (u: UserRef): AssignCandidate => ({
    id: u.id,
    displayName: u.displayName,
    workerType: (u.roles ?? []).join(', '),
    unit: u.unit ?? null,
    homeUnitId: u.homeUnitId ?? null,
    caseLoad: loads.get(u.id)?.open ?? 0,
    totalCases: loads.get(u.id)?.total ?? 0,
    available: true,
    zipCode: null,
  });
  const names = new Map((await deps.units.all(tx)).map((u) => [u.id, u.name]));
  const unitIds = new Set(
    [...workers, ...supervisors].map((u) => u.homeUnitId).filter((id): id is string => Boolean(id)),
  );
  const home = actor.access?.homeOrgUnitId ?? null;
  return {
    units: [...unitIds]
      .map((id) => ({ id, name: names.get(id) ?? '' }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    defaultUnitId: home && unitIds.has(home) ? home : null,
    workers: workers.map(row),
    supervisors: supervisors.map(row),
  };
}

/** What the Assign Case dialog sends: workers with a responsibility each, or another supervisor. */
export interface TeamChoice {
  readonly workers?: readonly { userId: string; responsibility: string }[] | undefined;
  readonly supervisorId?: string | undefined;
}

/**
 * Checks a team choice against the offered people (scope, increment 138) and returns the case's
 * worker: the first row whose responsibility is primary, else the first family worker, else the
 * first row (increment 145; the case keeps one worker column, every row is recorded as an
 * assignment).
 */
export function checkTeam(
  choice: TeamChoice,
  options: AssignOptions,
  responsibilities: readonly string[],
  rules: AssignmentRules = {},
) {
  const hasWorkers = Boolean(choice.workers?.length);
  if (hasWorkers === Boolean(choice.supervisorId)) {
    const message = 'Choose workers, or another supervisor.';
    throw new ValidationError(message, [{ field: 'workers', code: 'REQUIRED', message }]);
  }
  if (choice.supervisorId) {
    if (!options.supervisors.some((s) => s.id === choice.supervisorId)) {
      const message = 'Choose a supervisor in your area.';
      throw new ValidationError(message, [{ field: 'supervisorId', code: 'OUT_OF_SCOPE', message }]);
    }
    return { worker: null, supervisorId: choice.supervisorId, workers: [] };
  }
  const workers = choice.workers ?? [];
  if (new Set(workers.map((w) => w.userId)).size !== workers.length) {
    const message = 'Each worker is chosen once.';
    throw new ValidationError(message, [{ field: 'workers', code: 'DUPLICATE', message }]);
  }
  for (const w of workers) {
    if (!options.workers.some((o) => o.id === w.userId)) {
      const message = 'Choose a worker in your area.';
      throw new ValidationError(message, [{ field: 'workers', code: 'OUT_OF_SCOPE', message }]);
    }
    if (!responsibilities.includes(w.responsibility) || w.responsibility === 'supervisor') {
      const message = 'Choose a responsibility for each worker.';
      throw new ValidationError(message, [{ field: 'responsibility', code: 'INVALID', message }]);
    }
  }
  checkRules(workers, rules);
  const worker =
    workers.find((w) => w.responsibility === 'primary') ??
    workers.find((w) => w.responsibility === 'family') ??
    workers[0]!;
  return { worker, supervisorId: null, workers };
}

/**
 * Increment 175 (CJAMS Kinship Navigator document "Case Assignment"; casework.assignment-rules):
 * no child or administrative worker before the case has a family worker, and no more than one
 * family worker on the case.
 */
export interface AssignmentRules {
  readonly familyFirst?: boolean;
  readonly oneFamilyWorker?: boolean;
  /** The case already has a family worker (reassignment). */
  readonly hasFamilyWorker?: boolean;
}

function checkRules(workers: readonly { responsibility: string }[], rules: AssignmentRules): void {
  const families = workers.filter((w) => w.responsibility === 'family').length;
  if (rules.oneFamilyWorker && families > 1) {
    const message = 'No more than one family worker can be assigned to the same case.';
    throw new ValidationError(message, [{ field: 'responsibility', code: 'ONE_FAMILY_WORKER', message }]);
  }
  if (rules.familyFirst && !rules.hasFamilyWorker && families === 0) {
    const message =
      'Assign a family worker first: no child or administrative worker before the family worker.';
    throw new ValidationError(message, [{ field: 'responsibility', code: 'FAMILY_WORKER_FIRST', message }]);
  }
}

/**
 * Records every chosen worker (increment 120 dated assignments). The first of each responsibility
 * replaces the open one; the others are added alongside.
 */
export async function recordTeam(
  tx: Tx,
  assignments: CaseAssignments,
  recordType: string,
  recordId: string,
  workers: readonly { userId: string; responsibility: string }[],
): Promise<void> {
  const seen = new Set<string>();
  for (const w of workers) {
    await assignments.assign(tx, {
      recordType,
      recordId,
      userId: w.userId,
      responsibility: w.responsibility,
      alongside: seen.has(w.responsibility),
    });
    seen.add(w.responsibility);
  }
}
