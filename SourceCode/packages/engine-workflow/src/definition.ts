/**
 * Workflow definitions are data (engineering-standard §6.1, PR2). A record binds to one
 * definition version at creation and keeps it (ADR-004). This file holds the types only.
 */
export interface StateDefinition {
  readonly key: string;
  readonly label: string;
  readonly terminal?: boolean;
  /** Timers scheduled when the record enters this state. */
  readonly timers?: readonly TimerDefinition[];
}

export interface TimerDefinition {
  readonly key: string;
  /** Duration from state entry, e.g. `{ hours: 24 }` or `{ days: 30 }`. */
  readonly after: { readonly hours?: number; readonly days?: number };
  /** Action fired (or escalation raised) when the timer elapses. */
  readonly onElapsed:
    | { readonly kind: 'transition'; readonly action: string }
    | { readonly kind: 'escalate'; readonly to: string };
}

export interface TransitionDefinition {
  readonly action: string;
  readonly from: readonly string[];
  readonly to: string;
  /** Role ids allowed to perform the action; empty or absent means any authenticated actor with the permission. */
  readonly roles?: readonly string[];
  /** Guard keys evaluated by the host (rules engine); all must pass. */
  readonly guards?: readonly string[];
  readonly approval?: ApprovalDefinition;
}

export interface ApprovalDefinition {
  /** Role ids that may approve. The approver is resolved from the record by the host, never from the submitter's profile. */
  readonly approverRoles: readonly string[];
  /** PR3: submitter ≠ approver unless the definition explicitly allows it. */
  readonly allowSelfApproval?: boolean;
}

export interface WorkflowDefinition {
  readonly key: string;
  readonly version: number;
  readonly initial: string;
  readonly states: readonly StateDefinition[];
  readonly transitions: readonly TransitionDefinition[];
}

export interface Actor {
  readonly userId: string;
  readonly roles: readonly string[];
}

/** Result of a guard evaluation, supplied by the host so the engine stays pure. */
export type GuardEvaluator = (guardKey: string) => boolean;
