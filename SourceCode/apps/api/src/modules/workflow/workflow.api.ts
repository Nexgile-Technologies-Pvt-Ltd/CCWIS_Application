import { type AccessLevel, eventName } from '@ccwis/contracts';
import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionResult, DecisionTable, Scalar } from '@ccwis/engine-rules';
import type { Actor, WorkflowDefinition } from '@ccwis/engine-workflow';
import type { ActorContext, Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `workflow` module (engineering-standard §6.1; ADR-0004/0005; D1-1).
 * Definitions, rules and forms are read from effective configuration; approvals go through one
 * queue; timers carry due dates. Domain modules use these inside their own transactions.
 */
export interface BoundDefinition {
  readonly definition: WorkflowDefinition;
  /** Configuration version number the record binds to (stored on the record). */
  readonly version: number;
}

export interface DefinitionReader {
  /** The effective version, for new records. */
  currentWorkflow(tx: Tx, key: string): Promise<BoundDefinition>;
  /** The version a record is bound to. */
  workflowAt(tx: Tx, key: string, version: number): Promise<WorkflowDefinition>;
  /** Evaluates the effective decision table; the result names the table key and version (PR5). */
  decide(tx: Tx, key: string, facts: Readonly<Record<string, Scalar>>): Promise<DecisionResult>;
  rule(tx: Tx, key: string): Promise<DecisionTable>;
  form(tx: Tx, key: string): Promise<{ definition: FormDefinition; version: number }>;
  /** Increment 163: the version a record is bound to (a QA cycle's instrument). */
  formAt(tx: Tx, key: string, version: number): Promise<FormDefinition>;
}
export const DEFINITION_READER = Symbol('DEFINITION_READER');

export type ApprovalDecision = 'approve' | 'return';

export interface ApprovalSubmission {
  readonly subjectType: string;
  readonly subjectId: string;
  readonly recordType: string;
  readonly recordId: string;
  readonly kind: string;
  readonly title: string;
  readonly summary: string;
  readonly dueAt?: Date;
  /** Increment 84: route to one approver (the supervisor the submitter chose); others with the role can still decide. */
  readonly assignedTo?: string | null;
  /**
   * Increment 156 (CJAMS approval inbox and Decision tab): display facts the submitter adds, by key —
   * see APPROVAL_DETAIL. Never read by approval logic.
   */
  readonly details?: Readonly<Record<string, string>>;
}

/** Increment 156: the keys of ApprovalSubmission.details the inbox and decision grids show. */
export const APPROVAL_DETAIL = {
  /** PURCHASE AUTH ID. */
  reference: 'reference',
  /** SUB TYPE: the assessment template. */
  subType: 'subType',
  /** The submitter's comments (COMMENTS, REVIEWER COMMENTS). */
  comments: 'comments',
  /** Decision tab STATUS and RECOMMENDATION (closure Status and Decision codes). */
  status: 'status',
  recommendation: 'recommendation',
  /** Increment 202: an assessment's template key and result, the facts `work.approval-24h` reads. */
  template: 'template',
  result: 'result',
} as const;

export interface PendingApproval extends ApprovalSubmission {
  readonly id: string;
  readonly version: number;
  readonly submittedBy: string;
  readonly submittedAt: Date;
}

/**
 * Applies an approval decision to the record that owns it, inside the deciding transaction
 * (PR3). Each domain module registers one handler per approval kind it owns.
 */
export interface ApprovalHandler {
  readonly kinds: readonly string[];
  decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void | ApprovalOutcome>;
  /**
   * Where the item opens for this user, when the record page is not theirs to open (increment 58:
   * finance staff open a case's finance records). Undefined keeps the record's own page; '' means
   * no link. Increment 202: `subject` names the item under review (an assessment instance, A-13).
   * Increment 274: with the details it was sent with (the guardianship of an agreement review).
   */
  link?(
    recordId: string,
    granted: readonly string[],
    subject?: Pick<ApprovalSubmission, 'subjectType' | 'subjectId' | 'details'>,
  ): string | undefined;
  /**
   * Increment 163: whether the approval inbox shows items of these kinds to a user holding these
   * permission keys (QA reviews: only to QA supervisors, so findings stay within QA until approved).
   * Undefined shows them to every approver.
   */
  visibleTo?(granted: readonly string[]): boolean;
  /**
   * Increment 231 (OOH-D-32): the subject types whose approval trail this handler guards with
   * `canReadSubject`. Required when `canReadSubject` is set.
   */
  readonly subjectTypes?: readonly string[];
  /**
   * Increment 231 (OOH-D-32): whether the session user may read the subject (a placement, a living
   * arrangement) under the subject module's own read rule (module read permission, assignment, data
   * scope, restricted, sealed). The trail (`GET approvals/subjects/:type/:id/trail`) is refused
   * unless every handler guarding the subject type answers true. Answers false for a subject that
   * does not exist, so a refusal does not tell whether the record exists.
   */
  canReadSubject?(
    tx: Tx,
    subject: Pick<ApprovalSubmission, 'subjectType' | 'subjectId'>,
    permissions: SubjectPermissions,
  ): Promise<boolean>;
}
/** Increment 231: the session's permission grants as a guard reads them (`Principal.permissions`). */
export type SubjectPermissions = ReadonlyMap<string, AccessLevel> | undefined;

/**
 * Increment 231 (OOH-D-32): one request and its decision in a subject's approval trail, oldest
 * first: requested on and by, sent to, status, decided on and by, the justification sent with it
 * and the approver's reason.
 */
export interface ApprovalTrailRow {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  /** pending | approved | returned | cancelled */
  readonly status: string;
  readonly requestedAt: string;
  readonly requestedByName: string;
  readonly assignedToName: string | null;
  readonly decidedAt: string | null;
  readonly decidedByName: string | null;
  /** What the worker sent with the request: the comments detail, else the request summary. */
  readonly justification: string;
  /** The approver's reason (required on a return). */
  readonly note: string | null;
  /**
   * Increment 242 (B4): the request's version, sent as If-Match when the supervisor decides a pending
   * request from the record page (the removal's Removal Status Review).
   */
  readonly version?: number;
}
/** Domain modules register their handlers at start-up (onModuleInit). */
export interface ApprovalRegistry {
  register(handler: ApprovalHandler): void;
}
export const APPROVAL_REGISTRY = Symbol('APPROVAL_REGISTRY');

/**
 * Increment 141 (access follow-ups): the approval inbox shows an approver the items whose record
 * lies in the data scope of their `workflow.approval.decide` grant, and the items sent to them. The
 * module that owns a record type tells the queue each record's org unit (dependency inversion, as
 * approvals). A record type nobody registered (a payment run, a vendor, an AFCARS run) is not tied
 * to a unit and stays visible to every approver.
 */
export interface ApprovalUnits {
  readonly recordTypes: readonly string[];
  /** The org unit of each record (null: the record has no unit yet). */
  unitsOf(tx: Tx, recordIds: readonly string[]): Promise<Map<string, string | null>>;
  /**
   * Increment 156 (CJAMS approval inbox columns): what the inbox shows about each record — case and
   * intake numbers, head of household, received date, service type and sub type. Optional.
   */
  columnsOf?(tx: Tx, recordIds: readonly string[]): Promise<Map<string, ApprovalRecordColumns>>;
  /** Increment 162: the number each record is known by (notification labels). Optional. */
  labelsOf?(tx: Tx, recordIds: readonly string[]): Promise<Map<string, string>>;
}

/** Increment 156: the record facts of an approval inbox row (CJAMS CASE PENDING APPROVAL columns). */
export interface ApprovalRecordColumns {
  readonly caseNumber: string | null;
  readonly intakeNumber: string | null;
  readonly headOfHousehold: string | null;
  /** RECEIVED DATE & TIME: when the case was received (opened), ISO. */
  readonly receivedAt: string | null;
  readonly serviceType: string | null;
  readonly serviceSubType: string | null;
}
export interface ApprovalUnitsRegistry {
  register(units: ApprovalUnits): void;
}
export const APPROVAL_UNITS = Symbol('APPROVAL_UNITS');
/** The grant whose data scope limits the approval inbox. */
export const APPROVAL_DECIDE = 'workflow.approval.decide';

export interface ApprovalQueue {
  submit(tx: Tx, submission: ApprovalSubmission): Promise<string>;
  /**
   * Records the decision on the pending approval of a subject when the decision is taken on the
   * record itself (e.g. the screening decision page). Refuses self-approval (PR3).
   */
  /** Increment 118: the capabilities let a manager decide an item sent to another supervisor. */
  resolve(
    tx: Tx,
    subjectId: string,
    decision: ApprovalDecision,
    note?: string,
    capabilities?: readonly string[],
  ): Promise<void>;
  /** Cancels pending approvals of a subject (e.g. a report overridden or a case cancelled). */
  cancelFor(tx: Tx, subjectId: string): Promise<void>;
  /** Increment 125 (CJAMS Decision history): every request on the records, newest first. */
  historyFor(tx: Tx, recordIds: readonly string[]): Promise<ApprovalHistoryRow[]>;
  /** Increment 125: the pending request of a subject (who sent it, who it went to), if any. */
  /** Increment 156: with its id and version, so the record page can decide it (CJAMS Decision tab). */
  pendingFor(
    tx: Tx,
    subjectId: string,
  ): Promise<{ id: string; version: number; submittedBy: string; assignedTo: string | null } | null>;
}

/** One approval request and its outcome (increment 125). */
export interface ApprovalHistoryRow {
  readonly id: string;
  readonly kind: string;
  /** Increment 268: the record the decision is about (a guardianship, a plan). */
  readonly subjectId?: string;
  readonly title: string;
  readonly recordId: string;
  readonly submittedBy: string;
  readonly submittedAt: string;
  readonly assignedTo: string | null;
  /** pending | approved | returned | cancelled … */
  readonly status: string;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly note: string | null;
  /** Increment 156: the submitter's display facts (APPROVAL_DETAIL keys). */
  readonly details: Readonly<Record<string, string>>;
  /** Increment 269: the request's version (If-Match when the record's page decides it). */
  readonly version?: number;
}
export const APPROVAL_QUEUE = Symbol('APPROVAL_QUEUE');

/** A pending approval as the approval inbox lists it (GET /work/approvals). */
export interface PendingApprovalItem {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly title: string;
  readonly summary: string;
  readonly submittedAt: string;
  readonly dueAt: string | null;
  readonly ownSubmission: boolean;
  readonly link: string;
  readonly submittedByName: string;
  readonly within: { readonly hours: number; readonly reason: string; readonly by: string } | null;
  readonly subjectType: string;
  readonly subjectId: string;
}

/**
 * The user's approval inbox for the CCWIS Field mobile app (MOB-APR): the same items, filters and
 * links as GET /work/approvals. `granted` is every permission key the user holds.
 */
export interface ApprovalInbox {
  pending(actor: ActorContext, granted?: readonly string[]): Promise<readonly PendingApprovalItem[]>;
}
export const APPROVAL_INBOX = Symbol('APPROVAL_INBOX');

export interface TimerStart {
  readonly recordType: string;
  readonly recordId: string;
  readonly key: string;
  readonly label: string;
  readonly dueAt: Date;
  readonly ownerUserId?: string;
  readonly ruleRef?: string;
}

export interface Timers {
  start(tx: Tx, timer: TimerStart): Promise<void>;
  /** Marks open timers with this key on the record as satisfied (the thing was done). */
  satisfy(tx: Tx, recordId: string, key: string): Promise<void>;
  cancelAll(tx: Tx, recordId: string): Promise<void>;
  /** Increment 118: moves an open timer to a new due date (e.g. the completion clock after a pathway change). */
  reschedule(tx: Tx, recordId: string, key: string, dueAt: Date, ruleRef: string): Promise<void>;
  /** Reassigns open timers of a record to a new owner (e.g. case accepted or transferred). */
  reassign(tx: Tx, recordId: string, ownerUserId: string): Promise<void>;
  open(
    tx: Tx,
    recordId: string,
  ): Promise<readonly { key: string; label: string; dueAt: Date; status: string }[]>;
  /** Increment 162: open timers due before an instant, earliest first (reminders and escalation). */
  openDue(tx: Tx, before: Date, limit?: number): Promise<OpenTimer[]>;
}

/** Increment 162: an open timer, for the notification reminders. */
export interface OpenTimer {
  readonly id: string;
  readonly recordType: string;
  readonly recordId: string;
  readonly key: string;
  readonly label: string;
  readonly dueAt: Date;
  readonly ownerUserId: string | null;
}
export const TIMERS = Symbol('TIMERS');

/** Increment 120: one dated assignment of a user to a case. */
export interface CaseAssignmentView {
  readonly id: string;
  readonly userId: string;
  readonly responsibility: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly endReason: string | null;
  /** Increment 152 (CJAMS ASSIGNMENTS "Assigned By"): the user who made the assignment. */
  readonly assignedBy: string;
}

/**
 * Increment 120 (CJAMS ASSIGNMENTS tab; closure end-dates every caseworker assignment): who is
 * assigned to a case, from when to when, and with which responsibility.
 */
export interface CaseAssignments {
  /**
   * Starts an assignment, ending the open one with the same responsibility (reassigned). With
   * `alongside` (increment 145: several workers chosen together in Assign Case) the others stay open.
   */
  assign(
    tx: Tx,
    input: {
      recordType: string;
      recordId: string;
      userId: string;
      responsibility: string;
      alongside?: boolean;
    },
  ): Promise<void>;
  /** Increment 145: ends one user's open assignment(s) on the record, of one responsibility. */
  endFor(
    tx: Tx,
    input: { recordId: string; userId: string; responsibility: string; endReason: string },
  ): Promise<number>;
  /** Ends every open assignment on the record (e.g. case closed). */
  endAll(tx: Tx, recordId: string, endReason: string): Promise<number>;
  /** Increment 190 (KIN-32): a user's open assignments on records of one type (user deactivated). */
  openFor(
    tx: Tx,
    userId: string,
    recordType: string,
  ): Promise<{ recordId: string; responsibility: string }[]>;
  list(tx: Tx, recordId: string): Promise<CaseAssignmentView[]>;
  /**
   * Increment 145 (CJAMS Assign Case "CASE LOAD" and "TOTAL CASES"): per user, the cases (any
   * record type) with an open assignment, and every case ever assigned.
   */
  loads(tx: Tx, userIds: readonly string[]): Promise<Map<string, { open: number; total: number }>>;
}
export const CASE_ASSIGNMENTS = Symbol('CASE_ASSIGNMENTS');

export interface Numbering {
  /** Next business number, e.g. `IR-26-00042`, from a per-agency counter. */
  next(
    tx: Tx,
    sequence:
      | 'report'
      | 'investigation'
      | 'service-case'
      | 'person'
      | 'purchase-authorization'
      | 'icpc'
      | 'receivable'
      // Increment 150 (CJAMS contact notes): the contact ID on the notes list.
      | 'contact'
      // Increment 186 (FD 14 Payment ID, Payment Detail ID): finance payments and their lines.
      | 'payment'
      | 'payment-detail',
  ): Promise<string>;
}
export const NUMBERING = Symbol('NUMBERING');

/** A scheduled job (increment 64): when it is due, and what it does, in one transaction. */
export interface ScheduledJob {
  readonly key: string;
  /** The period to run now (e.g. 2026-10), or null when it is not due or turned off. */
  due(tx: Tx): Promise<string | null>;
  run(tx: Tx): Promise<Record<string, unknown>>;
}
/** Modules register their scheduled jobs at start-up (onModuleInit). */
export interface ScheduledJobs {
  register(job: ScheduledJob): void;
}
export const SCHEDULED_JOBS = Symbol('SCHEDULED_JOBS');

/** Hours from a decision table (`cps-ir.timer-durations`) added to an instant. */
export const addHours = (from: Date, hours: number): Date => new Date(from.getTime() + hours * 3_600_000);

/**
 * Increment 165 (supervisor workload view; model2 `sup-workload`): one open piece of work a worker
 * carries, told by the module that owns the record (dependency inversion, as ApprovalUnits).
 */
export interface WorkloadItem {
  /** The worker who carries it. */
  readonly userId: string;
  /** intake | investigation | service-case | placement (the `kind` input of work.workload-weights). */
  readonly kind: string;
  /** The program or response: the intake purpose, CPS pathway, program area or placement setting. */
  readonly subKind: string | null;
  readonly recordId: string;
  /** The business number shown (report, case, or the placement's case number). */
  readonly number: string;
  readonly status: string;
  /** When the work started (received, assigned, placed), ISO. */
  readonly openedAt: string | null;
  readonly link: string;
  /** Which existing dialog moves it to another worker: Assign Case (still with the supervisor) or Reassign. */
  readonly move: 'assign-investigation' | 'reassign-investigation' | 'reassign-service' | null;
}
export interface WorkloadSource {
  readonly kinds: readonly string[];
  /** Who carries this work: users holding this capability are the team members listed. */
  readonly workerCapability: string;
  /** The open work of these users (records the module considers open). */
  openFor(tx: Tx, userIds: readonly string[]): Promise<WorkloadItem[]>;
}
export interface WorkloadRegistry {
  register(source: WorkloadSource): void;
}
export const WORKLOAD_SOURCES = Symbol('WORKLOAD_SOURCES');
/** Increment 165: reads team workload; its data scope limits the teams (own, unit, county, agency). */
export const WORKLOAD_READ = 'workflow.workload.read';

export const WORKFLOW_EVENTS = {
  /** Increment 162: an item waits for an approver (payload: kind, record, submittedBy, assignedTo, title). */
  approvalSubmitted: eventName('workflow', 'Approval', 'Submitted'),
  approvalDecided: eventName('workflow', 'Approval', 'Decided'),
} as const;

/**
 * Increment 162: a record's org unit and number for other modules (the notification area filter
 * and labels), from what the owning modules registered for the approval inbox (APPROVAL_UNITS).
 * Unregistered record types answer null.
 */
export interface RecordFacts {
  unitOf(tx: Tx, recordType: string, recordId: string): Promise<string | null>;
  /** The case, intake or record number to show, or null. */
  labelOf(tx: Tx, recordType: string, recordId: string): Promise<string | null>;
}
export const RECORD_FACTS = Symbol('RECORD_FACTS');

/** Links for queue items and timelines, by record type. */
export function recordLink(recordType: string, recordId: string): string {
  if (recordType === 'intake.report') return `/app/intake/reports/${recordId}`;
  if (recordType === 'investigation' || recordType === 'investigation.case')
    return `/app/investigation/cases/${recordId}`;
  if (recordType === 'casework.service-case') return `/app/casework/cases/${recordId}`;
  if (recordType === 'person') return `/app/persons/${recordId}`;
  if (recordType === 'finance.payment-run') return `/app/finance/runs/${recordId}`;
  if (recordType === 'finance.purchases') return '/app/finance/purchases';
  if (recordType === 'finance.ancillary') return '/app/finance/ancillary';
  if (recordType === 'finance.maintenance') return '/app/finance/maintenance';
  if (recordType === 'finance.receivables') return '/app/finance/receivables';
  if (recordType === 'finance.vendors') return '/app/finance/vendors';
  if (recordType === 'icpc.request' || recordType === 'icpc.incoming') return '/app/icpc';
  if (recordType === 'reporting.afcars-run') return `/app/reporting/afcars/${recordId}`;
  if (recordType === 'reporting.nytd-run') return `/app/reporting/nytd/${recordId}`;
  if (recordType === 'reporting.qa-cycle') return `/app/reporting/qa/${recordId}`;
  if (recordType === 'reporting.qa-review') return `/app/reporting/qa/reviews/${recordId}`;
  if (recordType === 'eligibility.ive-determination') return `/app/eligibility/determinations/${recordId}`;
  return '/app/home';
}

/** Assessment templates and results (increment 91; shared by CPS cases and service cases since increment 96). */
export {
  assessmentResult,
  type CatalogueEntry,
  catalogueEntry,
  categories,
  /** Increment 223: the served form with its tables attached (the assessment PDF). */
  resolveForm,
  startableEntry,
} from './internal/assessment-results.js';
/** Increment 211: the follow-ups an approved assessment raises (outbox facts). */
export {
  ASSESSMENT_FOLLOW_UP_EVENT,
  assessmentFollowUps,
  publishFollowUps,
  publishPersonFollowUp,
  publishSaveFollowUps,
  type PersonFollowUp,
} from './internal/assessment-follow-ups.js';
/** Increment 205: follow-up due items on a case (the form rail) and marking them done. */
export { type CaseFollowUp, caseFollowUps, followUpsDone } from './internal/follow-up-items.js';
/** Increment 207: an approved best interest determination's outcome for the Education record. */
export {
  EDUCATION_OUTCOME_TABLE,
  type EducationOutcome,
  educationOutcomes,
  recordEducationOutcomes,
} from './internal/assessment-education.js';
/** Increment 201: the one assessment lifecycle both case modules apply. */
export {
  addMonthsOn,
  ASSESSMENT_DONE,
  ASSESSMENT_EDITABLE,
  ASSESSMENT_FINISHED,
  type AssessmentReviewInput,
  type AssessmentStatus,
  assertEditable,
  assertOffered,
  assertReview,
  assessmentHistory,
  assessmentLink,
  catalogueFor,
  checkedDocuments,
  type InstanceFacts,
  copiedAnswers,
  listed,
  offeredOn,
  reassessmentDueOn,
  type RequiredDocument,
  requiredDocuments,
  savedStatus,
  startable,
  timeframesOf,
} from './internal/assessment-lifecycle.js';
/** Increment 202: the inbox's assessment link (A-13) and its configurable 24-hour flag (A-12). */
export { assessmentApprovalLink, type ApprovalWithin } from './internal/approval-urgency.js';

/**
 * Increment 229 (OOH-D-47): what a handler tells the approver after a decision: an information
 * message from the record type's rules (a hospitalization: check the child's Health ›
 * Hospitalization) and, optionally, where to check it. The decide endpoint returns it with the
 * decision; a handler that returns nothing adds nothing.
 */
export interface ApprovalOutcome {
  readonly message?: string | undefined;
  /** An application path and its query (`/app/persons/<id>`, `{ section: 'hospitalization' }`). */
  readonly link?: { readonly path: string; readonly query?: Readonly<Record<string, string>> } | undefined;
  /**
   * Increment 249: the success toast when the handler knows it better than the inbox's
   * `work.approval-decisions` (a purchase authorization's next status, "Forwarded to funding approval").
   */
  readonly toast?: string | undefined;
}
