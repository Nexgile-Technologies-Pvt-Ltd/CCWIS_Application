import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import type {
  Actor,
  GuardEvaluator,
  TimerDefinition,
  TransitionDefinition,
  WorkflowDefinition,
} from './definition.js';

export interface TransitionPlan {
  readonly definitionKey: string;
  readonly definitionVersion: number;
  readonly action: string;
  readonly from: string;
  readonly to: string;
  readonly approvalRequired: boolean;
  /** Timers to schedule on entering `to` (the host persists them in the same transaction). */
  readonly timers: readonly TimerDefinition[];
}

/** Structural checks a definition must pass before it can be published. */
export function validateDefinition(def: WorkflowDefinition): string[] {
  const problems: string[] = [];
  const keys = new Set(def.states.map((s) => s.key));
  if (keys.size !== def.states.length) problems.push('duplicate state keys');
  if (!keys.has(def.initial)) problems.push(`initial state "${def.initial}" is not defined`);
  for (const t of def.transitions) {
    if (!keys.has(t.to)) problems.push(`transition "${t.action}" targets unknown state "${t.to}"`);
    for (const f of t.from) {
      if (!keys.has(f)) problems.push(`transition "${t.action}" starts from unknown state "${f}"`);
    }
    if (t.approval && t.approval.approverRoles.length === 0) {
      problems.push(`transition "${t.action}" requires approval but names no approver roles`);
    }
  }
  return problems;
}

function roleAllowed(t: TransitionDefinition, actor: Actor): boolean {
  return !t.roles || t.roles.length === 0 || t.roles.some((r) => actor.roles.includes(r));
}

/** Actions the actor may take from the current status (drives buttons; the server re-checks). */
export function availableActions(def: WorkflowDefinition, status: string, actor: Actor): string[] {
  return def.transitions.filter((t) => t.from.includes(status) && roleAllowed(t, actor)).map((t) => t.action);
}

/** Plans a transition; throws a typed error if it is not allowed. Never mutates anything. */
export function planTransition(
  def: WorkflowDefinition,
  status: string,
  action: string,
  actor: Actor,
  evaluateGuard: GuardEvaluator = () => true,
): TransitionPlan {
  const t = def.transitions.find((x) => x.action === action && x.from.includes(status));
  if (!t) {
    throw new InvalidTransitionError(`Action "${action}" is not available in status "${status}"`);
  }
  if (!roleAllowed(t, actor)) {
    throw new ForbiddenError(`Action "${action}" is not permitted for this role`);
  }
  const failed = (t.guards ?? []).filter((g) => !evaluateGuard(g));
  if (failed.length > 0) {
    throw new ValidationError(
      `Action "${action}" is blocked by unmet conditions`,
      failed.map((g) => ({ code: 'GUARD_FAILED', field: g, message: `Condition ${g} is not met` })),
    );
  }
  const target = def.states.find((s) => s.key === t.to);
  return {
    definitionKey: def.key,
    definitionVersion: def.version,
    action,
    from: status,
    to: t.to,
    approvalRequired: Boolean(t.approval),
    timers: target?.timers ?? [],
  };
}

/** PR3: checks that `approver` may approve what `submitterId` submitted for this transition. */
export function assertCanApprove(
  def: WorkflowDefinition,
  action: string,
  submitterId: string,
  approver: Actor,
): void {
  const t = def.transitions.find((x) => x.action === action);
  if (!t?.approval) {
    throw new InvalidTransitionError(`Action "${action}" does not require approval`);
  }
  if (!t.approval.approverRoles.some((r) => approver.roles.includes(r))) {
    throw new ForbiddenError('Approver does not hold an approving role for this action');
  }
  if (!t.approval.allowSelfApproval && approver.userId === submitterId) {
    throw new ForbiddenError('The submitter cannot approve their own submission');
  }
}

/** Due instant of a timer from the state-entry instant (calendar-day handling in agency TZ comes with v1). */
export function timerDueAt(timer: TimerDefinition, enteredAt: Date): Date {
  const hours = (timer.after.hours ?? 0) + (timer.after.days ?? 0) * 24;
  return new Date(enteredAt.getTime() + hours * 3_600_000);
}
